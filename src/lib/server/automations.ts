import { and, asc, eq, isNull } from 'drizzle-orm';
import { db, type Db, type Tx } from '#lib/server/db/index.js';
import { campaign, offerTemplate, type CampaignType } from '#lib/server/db/schema.js';

/** The gift a new restaurant's welcome opens with. */
export interface WelcomeGift {
	description: string;
	promoCode: string | null;
}

type Automation = Exclude<CampaignType, 'broadcast'>;

// The welcome is never off: switched off it would take signups and give nothing back. The
// referral is born ready but off, because the restaurant must agree to honour the reward.
const DEFAULTS: Record<Automation, { name: string; status: 'active' | 'draft' }> = {
	welcome: { name: 'Welcome offer', status: 'active' },
	birthday: { name: 'Birthday offer', status: 'active' },
	referral: { name: 'Refer a friend', status: 'draft' }
};

const REFERRAL_REWARD = '$5 off $15';
const REFERRAL_CAP = 5;

/**
 * Creates whichever of the welcome, birthday and referral automations the restaurant lacks,
 * each with its first gift, and never touches one that exists. Given `welcome`, it is creating
 * the restaurant: each starts in its default state, and the birthday opens on the welcome's
 * words without its code. Without it, gaps are filled from the welcome on file and start off.
 * The partial unique indexes on `campaign.type` are the lock, so two calls make one of each.
 */
export async function ensureAutomations(
	restaurantId: string,
	{ welcome, tx }: { welcome?: WelcomeGift; tx?: Db | Tx } = {}
): Promise<void> {
	const run = async (t: Db | Tx) => {
		const status = (type: Automation) => (welcome ? DEFAULTS[type].status : 'draft');
		if (welcome) await create(t, restaurantId, 'welcome', 'active', welcome);
		const words = welcome?.description ?? (await welcomeWords(t, restaurantId));
		if (words) {
			await create(t, restaurantId, 'birthday', status('birthday'), {
				description: words,
				promoCode: null
			});
		}
		await create(
			t,
			restaurantId,
			'referral',
			status('referral'),
			{ description: REFERRAL_REWARD, promoCode: null },
			REFERRAL_CAP
		);
	};
	await (tx ? run(tx) : db().transaction(run));
}

async function create(
	t: Db | Tx,
	restaurantId: string,
	type: Automation,
	status: 'active' | 'draft',
	gift: WelcomeGift,
	rewardCap: number | null = null
): Promise<void> {
	const { name } = DEFAULTS[type];
	const [row] = await t
		.insert(campaign)
		.values({ restaurantId, type, name, channels: 'both', status, rewardCap })
		.onConflictDoNothing()
		.returning({ id: campaign.id });
	if (!row) return;
	await t.insert(offerTemplate).values({
		restaurantId,
		campaignId: row.id,
		name,
		description: gift.description,
		promoCode: gift.promoCode
	});
}

/** The welcome's first live gift, which a birthday created later opens on. */
async function welcomeWords(t: Db | Tx, restaurantId: string): Promise<string | undefined> {
	const [row] = await t
		.select({ description: offerTemplate.description })
		.from(offerTemplate)
		.innerJoin(campaign, eq(campaign.id, offerTemplate.campaignId))
		.where(
			and(
				eq(campaign.restaurantId, restaurantId),
				eq(campaign.type, 'welcome'),
				isNull(offerTemplate.retiredAt)
			)
		)
		.orderBy(asc(offerTemplate.position))
		.limit(1);
	return row?.description;
}
