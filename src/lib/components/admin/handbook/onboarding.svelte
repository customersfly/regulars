<script lang="ts">
  import * as Table from '$lib/components/ui/table';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import Callout from './callout.svelte';
  import Step from './step.svelte';

  /**
   * The four steps, in the order they are done.
   *
   * `docs/provisioning.md` is the runbook this is drawn from and stays the
   * longer of the two. What is here is what an admin needs while they are
   * inside the console doing it: where the control is, what the field costs
   * when it is wrong, and which decisions cannot be taken back.
   *
   * The field table is the one place the eleven values are listed with who may
   * change each afterwards, which is the question a handover raises and neither
   * form answers on its own.
   */

  /** The five gaps `/admin` flags, and what each silently costs. */
  const GAPS = [
    {
      label: 'No owner invited',
      consequence:
        'Nobody at the restaurant can see a thing. The loop still runs; they just cannot watch it.'
    },
    {
      label: 'No ordering site',
      consequence:
        'Every offer link answers 404. Signups keep working, so this fails silently and completely.'
    },
    {
      label: 'No postal address',
      consequence:
        "CustomersFly's address goes in the compliance footer of that restaurant's guest email instead of its own."
    },
    {
      label: 'No Google review link',
      consequence:
        'The review request is never sent at all. The stage is skipped rather than failed, so nothing appears anywhere.'
    },
    {
      label: 'No reply-to address',
      consequence:
        'A guest who replies reaches nobody. Our sending address does not receive mail, and nothing bounces to say so.'
    }
  ];
</script>

<div class="flex flex-col gap-8">
  <div class="flex flex-col gap-3">
    <h4
      id="before-you-start"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Before the first step
    </h4>
    <p>
      Have the restaurant's Google listing to hand: the form searches it, and a pick fills in four
      fields that are tedious and error-prone to type.
    </p>
    <p>
      <strong>There is nothing to provision per restaurant for texts.</strong> Every restaurant sends
      from the same number inside one messaging service, and the welcome and birthday campaigns are both
      created on email and text. A restaurant provisioned by the steps below texts its first guest the
      moment it takes a signup, asks for the review a day or two after that guest uses their gift (online
      or in store) and wishes them a happy birthday, with no extra step from anyone.
    </p>
  </div>

  <ol class="flex list-none flex-col gap-8">
    <Step id="create" n={1} title="Create the restaurant">
      <p>
        <a class="font-medium underline underline-offset-4" href="/admin/restaurants/new">
          New restaurant
        </a>
        is <strong>three steps and one save</strong>. Nothing is written until
        <em>Create restaurant</em> on the last step, and no step is ever unmounted along the way, so
        a logo picked on step three survives being sent back to step one.
      </p>
      <p>
        <strong>Use the preview panel down the right.</strong> It draws the guest's side of what is
        being typed: the signup page they land on and the welcome message they get. It is the only
        place the offer wording, the promo code and the ordering host are seen together before a
        guest sees them: the <em>first</em> offer's, which is what this form writes. A welcome can offer
        up to five, and every offer is the owner's once the restaurant exists.
      </p>
      <p>
        <strong>Search Google first.</strong> Picking a result fills in the name, postal address, timezone
        and Google review link, derives the slug, stores the place ID the review counts are later read
        through, and prefills the ordering site from the listing's website, but only while that field
        is still empty. Everything stays editable afterwards. With no Places key configured the search
        is hidden and every field is typed by hand.
      </p>

      <!-- `overflow-x-auto`, not the console's usual `overflow-hidden`: those
           tables have a whole page to sit in and this one has a prose column,
           so hiding the overflow silently drops the last column rather than
           letting it be reached. Requiredness rides in the field's own cell
           for the same reason — a fourth column does not fit here, and it is a
           property of the field rather than an answer about it. -->
      <div class="overflow-x-auto rounded-xl border bg-card">
        <Table.Root>
          <Table.Header>
            <Table.Row>
              <Table.Head class="w-40">Field</Table.Head>
              <Table.Head>What it does</Table.Head>
              <Table.Head class="w-32 whitespace-normal">Changed later by</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            <Table.Row>
              <Table.Cell class="align-top font-medium whitespace-normal">
                First welcome offer
                <span class="mt-0.5 block text-xs font-normal text-muted-foreground">Required</span>
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">
                Shown to guests verbatim: "A free mezze plate on your next visit". Also the text the
                birthday campaign opens on. The welcome can give guests a choice of up to five
                offers; this is the first, and every offer is the owner's from then on.
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">Owner, from Campaigns</Table.Cell>
            </Table.Row>
            <Table.Row>
              <Table.Cell class="align-top font-medium whitespace-normal">
                How guests use it
                <span class="mt-0.5 block text-xs font-normal text-muted-foreground">Required</span>
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">
                Online only, in the restaurant only, or either. Decides what every offer link does:
                a straight redirect to the ordering site, or a hosted page with a "Redeem in store"
                button that shows staff a ten-minute countdown. Ask how their guests actually order
                before choosing.
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">CustomersFly only</Table.Cell>
            </Table.Row>
            <Table.Row>
              <Table.Cell class="align-top font-medium whitespace-normal">
                Ordering site link
                <span class="mt-0.5 block text-xs font-normal text-muted-foreground"
                  >Required when the mode includes online</span
                >
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">
                Where the online door sends guests. Check it is the actual online-ordering page and
                not just the homepage. An in-store-only restaurant may leave it empty.
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">Owner, from Settings</Table.Cell>
            </Table.Row>
            <Table.Row>
              <Table.Cell class="align-top font-medium whitespace-normal">
                Welcome promo code
                <span class="mt-0.5 block text-xs font-normal text-muted-foreground">Optional</span>
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">
                Letters, digits and dashes, 2–16 characters, uppercased on save. A literal code the
                restaurant's own POS honours at checkout. We never validate it.
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">Owner, from Campaigns</Table.Cell>
            </Table.Row>
            <Table.Row>
              <Table.Cell class="align-top font-medium whitespace-normal">
                Reply-to address
                <span class="mt-0.5 block text-xs font-normal text-muted-foreground">Optional</span>
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">
                The Reply-To on every email we send for them. Our sending address does not receive
                mail, so without it a guest who replies reaches nobody.
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">Owner, from Settings</Table.Cell>
            </Table.Row>
            <Table.Row>
              <Table.Cell class="align-top font-medium whitespace-normal">
                Postal address
                <span class="mt-0.5 block text-xs font-normal text-muted-foreground">Optional</span>
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">
                The compliance footer on guest email. Empty means CustomersFly's address appears
                there instead of the restaurant's.
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">Admin only</Table.Cell>
            </Table.Row>
            <Table.Row>
              <Table.Cell class="align-top font-medium whitespace-normal">
                Google review link
                <span class="mt-0.5 block text-xs font-normal text-muted-foreground">Optional</span>
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">
                Where the review request sends guests. Without it the review request is never sent
                at all.
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">Admin only</Table.Cell>
            </Table.Row>
            <Table.Row>
              <Table.Cell class="align-top font-medium whitespace-normal">
                Timezone
                <span class="mt-0.5 block text-xs font-normal text-muted-foreground">Required</span>
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">
                Decides how every date reads and when local-time sends fire: the birthday offer at
                9am, a scheduled campaign at the hour it was typed.
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">Admin only</Table.Cell>
            </Table.Row>
            <Table.Row>
              <Table.Cell class="align-top font-medium whitespace-normal">
                Logo
                <span class="mt-0.5 block text-xs font-normal text-muted-foreground">Optional</span>
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">
                PNG, JPEG or WebP up to 2 MB. SVG is rejected, being a scriptable document served
                from our own origin. Any proportions: shown at a fixed height and never cropped, on the
                signup page and atop every guest email; without
                one both show the restaurant's initial, the same initial in each.
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">Owner, from Settings</Table.Cell>
            </Table.Row>
            <Table.Row>
              <Table.Cell class="align-top font-medium whitespace-normal">
                Slug
                <span class="mt-0.5 block text-xs font-normal text-muted-foreground">Derived</span>
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">
                The address of the signup page and of the owner's dashboard. Editable on this form
                and nowhere afterwards.
              </Table.Cell>
              <Table.Cell class="align-top whitespace-normal">Nobody</Table.Cell>
            </Table.Row>
          </Table.Body>
        </Table.Root>
      </div>

      <Callout title="The slug cannot be changed afterwards">
        It is fixed once the restaurant exists, enforced on the server rather than merely disabled
        in the form, because the printed QR codes point at
        <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">/{'{slug}'}/vip</code>. A
        slug typed wrong is a reprint of every table card. Read it once before saving.
      </Callout>

      <Callout title="No ordering site means the online door has nowhere to go">
        For an online-only restaurant every offer link answers 404; for one with both doors the page
        shows "Redeem in store" alone. It is flagged on the setup list rather than gated at signup,
        deliberately. So a restaurant with the field empty will happily take signups all evening
        and send every one of those guests to a dead link, with no error raised anywhere. This is
        the gap worth closing first. An in-store-only restaurant has no such door, and no such gap.
      </Callout>

      <p>
        Creating the restaurant sets up its welcome campaign and offer template by itself. It also
        creates a <strong>birthday campaign that is already sending</strong>, on email and text.
      </p>

      <Callout title="The birthday offer opens on the welcome offer's text">
        The birthday campaign is created carrying the same wording typed into the welcome offer box,
        so that box wants to be an offer the restaurant is happy to honour on any day of the year,
        not only at signup. The promo code is not copied across.
        <strong>There is no admin step here. Leave it alone.</strong> The wording and the switch
        are the owner's, on their own Campaigns page. A restaurant provisioned before this
        automation existed gains its campaign the next time anyone saves its settings, and that one
        arrives switched <em>off</em>: its owner has never been shown the feature, and a save about
        something else must not start texting their guests.
      </Callout>
    </Step>

    <Step id="invite-owner" n={2} title="Invite the owner">
      <p>
        The restaurant's own page → <strong>Owner access</strong> → <strong>Invite owner</strong>.
        That is the only place to invite from; the restaurant list carries no button for it,
        deliberately: inviting and removing an owner are the same work on the same list of people,
        so they sit together on the page the owner belongs to.
      </p>
      <p>
        <strong>An email that already owns a restaurant can be given another one.</strong> Inviting an
        existing owner adds the new restaurant to their account rather than refusing; they sign in once
        and switch between restaurants from the dashboard. Several owners on one restaurant is equally
        fine. Inviting the same owner to the same restaurant twice is harmless: it is the admin confirming
        something already true, and nothing changes.
      </p>
      <p>
        The owner gets an email with a sign-in link. There is no password and no invitation token:
        they get a code by email each time they sign in.
      </p>
      <Callout title="An admin's own address cannot double as an owner's">
        Inviting an administrator's address is refused, because an admin already reaches every
        restaurant. It is the first thing hit when onboarding a test restaurant under one's own
        email. Use a separate address for that.
      </Callout>
      <p>
        <strong>Taking a restaurant away from an owner</strong> (a sold restaurant, a partner who
        left, a test owner you are done with) is the same card, <strong>Remove</strong> beside their
        email. It removes that one link and nothing else: the account stays, any other restaurant it holds
        stays, and an owner left with none simply has nothing to look at until they are invited somewhere.
        Nothing is sent to them. A dashboard they have open loses the restaurant on its next click, since
        every page re-checks the membership. Deleting an account outright is still a by-hand operation.
      </p>
    </Step>

    <Step id="qr-and-card" n={3} title="Print the QR code">
      <p>
        The restaurant's <strong>QR &amp; print</strong> tab shows the code and serves the
        downloads. It points at
        <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">/{'{slug}'}/vip</code>.
        Send the printer the SVG; the PNG is the one that goes into a design tool or a post.
      </p>
      <p>
        The same page turns the code into the <strong>printed table card</strong>. It carries a
        ready-made prompt for whatever AI agent you use: copy it, hand it over together with the
        downloaded SVG, and it comes back as a half-Letter (5.5 × 8.5 in) PDF in the restaurant's
        colours. Upload the finished PDF on the same page; it is kept there per restaurant, so a
        reprint is a download rather than a redesign. The app never generates the PDF itself,
        because no PDF library runs on the worker. A restaurant with no welcome offer gets no prompt
        at all: a printed card must not advertise a gift that is neither configured nor claimable.
      </p>
      <p>
        The owner has the same code on their own dashboard, as a print-ready PNG, and the card PDF
        as a download whenever one has been made. They never need to ask us for a reprint: the slug
        cannot change, so an old code and a new one are the same code.
      </p>
      <p>
        When a local business agrees to put a card in its window, add it under
        <strong>Partner codes</strong> on the same tab. It is the same signup page with a key on the
        end,
        <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]"
          >/{'{slug}'}/vip?via=main-street-barber</code
        >, so every guest who joins from that window is credited to that partner, and gets exactly the
        same welcome offers. The key is printed, so it cannot be changed; make a new code instead. Each
        code has its own page with the same card recipe and its own downloads. Retire a code when the
        partnership ends: a guest who still scans it is still credited to it, and one whose key names
        nothing at all simply joins as direct.
      </p>
    </Step>

    <Step id="handover" n={4} title="Hand over">
      <p>The restaurant needs two things:</p>
      <ul class="ml-5 flex list-disc flex-col gap-1.5">
        <li>
          The <strong>owner's email address</strong>: they sign in and get a code by email.
        </li>
        <li>
          The <strong>printed QR code</strong> for the table (the half-Letter card when one has been
          made, the bare code otherwise) and a note that their dashboard holds both files, so reprints
          do not come through us.
        </li>
      </ul>
      <p>
        Worth saying at the same time: the <strong>welcome offers</strong>, the
        <strong>logo</strong>, the <strong>ordering site link</strong> and the
        <strong>reply-to address</strong> are theirs to change, on their own Campaigns and Settings pages.
        If what we entered at creation goes stale they do not need to come back to us for it. After
        creation our restaurant page does not edit those four at all: we change them through Owner view
        too. The reply-to is the one most likely to: a restaurant that changes its info@ address will
        otherwise go on losing guest replies silently, and nothing bounces to tell them.
      </p>
      <p>
        And the three facts about texts an owner should hear from us rather than discover: they
        reach only the guests who ticked the box, they cost money per message, and a guest who
        replies STOP stops hearing from every restaurant on the shared number, not only theirs.
      </p>
    </Step>
  </ol>

  <div class="flex flex-col gap-3">
    <h4
      id="verify"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Verifying it worked
    </h4>
    <p>
      <strong
        >Start at <a class="font-medium underline underline-offset-4" href="/admin">/admin</a
        >.</strong
      >
      Each restaurant's card carries a <strong>Setup</strong> line naming anything still missing,
      and reads <em>Ready</em> when there is nothing left. Beside it, seven days of signups, so a restaurant
      whose QR code never made it onto the tables is visible without opening it. Opening the restaurant
      expands the same verdict into what each gap actually costs.
    </p>
    <p>
      Those gaps are worth finishing even though the restaurant takes signups without them. Each
      degrades something quietly, with no error raised anywhere:
    </p>
    <ul class="grid gap-3 sm:grid-cols-2 sm:gap-x-6">
      {#each GAPS as gap (gap.label)}
        <li class="h-full rounded-lg border bg-background/40 p-3 text-sm">
          <span class="flex items-center gap-1.5 font-medium">
            <CircleAlertIcon class="size-3.5 shrink-0 text-muted-foreground" />
            {gap.label}
          </span>
          <p class="mt-1 text-xs text-muted-foreground">{gap.consequence}</p>
        </li>
      {/each}
    </ul>
    <p>
      Check the <strong>Scheduled jobs</strong> card on the same page while you are there. If one
      reads <em>Overdue</em>, the sequence is not running and no reminder or review request will go
      out for anyone, though welcome messages keep going out regardless, since the signup sends
      them.
    </p>
    <p>
      The owner's dashboard is the confirmation the <em>restaurant</em> sees: the signup, and after the
      guest uses their gift, the click or the in-store redemption and the rate. For a restaurant with
      an in-store door, show its staff the countdown screen on your own phone before the first guest does,
      from the demo, which has both doors.
    </p>
    <Callout tone="note" title="Do not promise review numbers on the first day">
      The Google review count is baselined at provisioning (the first reading is that restaurant's
      starting total), so net-new reviews only start appearing from the following day. Until then
      the dashboard says it is tracking rather than showing a zero that would read as failure.
    </Callout>
    <Callout tone="note" title="A signup that appears to do nothing is usually the phone field">
      The guest signup form gives no visible error when the phone number is missing or unparseable:
      native validation blocks the submit silently. If a test signup seems to do nothing at all,
      that is the usual cause.
    </Callout>
  </div>
</div>
