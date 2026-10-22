import { error, invalid } from '@sveltejs/kit';
import { form, getRequestEvent } from '$app/server';
import * as v from 'valibot';
import { ownerRestaurant } from '#lib/server/access.js';
import {
  AUTOMATION_POLICY,
  AUTOMATION_TYPES,
  addOffer as addToSet,
  moveOffer as moveInSet,
  offerFromForm,
  restoreOffer as restoreToSet,
  retireOffer as retireFromSet,
  saveOffer as saveInSet,
  switchAutomation,
  switchTexts,
  type AutomationType,
  type OfferSetFailure,
  type TextSwitch
} from '#lib/server/automations.js';
import { rewardCapProblem, setRewardCap } from '#lib/server/referrals.js';
import { stageFollows } from '#lib/server/stages.js';

/**
 * The page's `[type]`, validated rather than cast, as the load validates it: it
 * reaches a `campaign.type` comparison.
 */
function automationType(): AutomationType {
  const found = AUTOMATION_TYPES.find((t) => t === getRequestEvent().params.type);
  if (!found) error(404, 'There is no automation of that kind.');
  return found;
}

const notSetUp = (type: AutomationType) => `This restaurant has no ${type} offer set up yet.`;

const text = v.pipe(v.optional(v.string(), ''), v.trim());

const offer = {
  description: text,
  promoCode: text,
  // Left out, not emptied, by an in-store restaurant's form, which has no Link field.
  orderingUrl: v.optional(v.pipe(v.string(), v.trim()))
};

/**
 * A row's offer: `.for(offer.id)` posts it as `id`. Scoped by the restaurant's
 * own automation in every writer, so another's id matches nothing.
 */
const row = { id: v.string() };

const OFFER_SET_MESSAGES: Record<OfferSetFailure, (type: AutomationType) => string> = {
  'no-campaign': notSetUp,
  missing: () => 'That offer is no longer here. Reload the page.',
  cap: (type) =>
    AUTOMATION_POLICY[type].maxOffers === 1
      ? 'This automation sends one offer.'
      : `You can send up to ${AUTOMATION_POLICY[type].maxOffers} ${type} offers at once. Retire one to make room.`,
  last: (type) =>
    `The ${type} offer needs at least one offer to send. Add another before retiring this one.`
};

/** An offer-set writer's answer, as the form returns it. */
function answered(
  result: { ok: true } | { ok: false; reason: OfferSetFailure },
  type: AutomationType
) {
  if (!result.ok) invalid(OFFER_SET_MESSAGES[result.reason](type));
  return { ok: true as const };
}

async function textSwitch(restaurantId: string, type: AutomationType, column: TextSwitch) {
  const result = await switchTexts(restaurantId, type, column);
  if (result.ok) return { texts: result.texts };
  if (result.reason === 'no-campaign') invalid(notSetUp(type));
  invalid(
    'This campaign is set to send by text only, so this switch cannot turn texts off. That would leave it with no way to reach anyone. Change its channels first.'
  );
}

export const saveOffer = form(v.object({ ...row, ...offer }), async ({ id, ...posted }) => {
  const rest = await ownerRestaurant();
  const type = automationType();
  const parsed = offerFromForm(posted);
  if ('message' in parsed) invalid(parsed.message);
  return answered(await saveInSet(rest.id, type, id, parsed.values), type);
});

export const addOffer = form(v.object(offer), async (posted) => {
  const rest = await ownerRestaurant();
  const type = automationType();
  const parsed = offerFromForm(posted);
  if ('message' in parsed) invalid(parsed.message);
  return answered(await addToSet(rest.id, type, parsed.values), type);
});

// The direction is posted, not the position: a stale page can name a neighbour that moved.
export const moveOffer = form(
  v.object({ ...row, direction: v.picklist(['up', 'down'], 'That is not a direction.') }),
  async ({ id, direction }) => {
    const rest = await ownerRestaurant();
    const type = automationType();
    return answered(await moveInSet(rest.id, type, id, direction), type);
  }
);

export const retireOffer = form(v.object(row), async ({ id }) => {
  const rest = await ownerRestaurant();
  const type = automationType();
  return answered(await retireFromSet(rest.id, type, id), type);
});

export const restoreOffer = form(v.object(row), async ({ id }) => {
  const rest = await ownerRestaurant();
  const type = automationType();
  return answered(await restoreToSet(rest.id, type, id), type);
});

export const toggle = form(async () => {
  const rest = await ownerRestaurant();
  const type = automationType();
  const result = await switchAutomation(rest.id, type);
  if (result.ok) return { active: result.active };
  invalid(
    result.reason === 'always-on' ? 'The welcome offer cannot be switched off.' : notSetUp(type)
  );
});

// Referral only: no other campaign reads the column. An empty box posts nothing.
export const saveCap = form(v.object({ cap: v.optional(v.number()) }), async ({ cap }, issue) => {
  const rest = await ownerRestaurant();
  if (automationType() !== 'referral') {
    invalid(issue.cap('Only the referral programme has a reward limit.'));
  }
  const limit = cap ?? NaN;
  const problem = rewardCapProblem(limit);
  if (problem) invalid(issue.cap(problem));
  if (!(await setRewardCap(rest.id, limit))) invalid(issue.cap(notSetUp('referral')));
  return { capSaved: true as const };
});

// Three forms rather than one taking a column name: a posted column name is
// a field somebody can post something else in.
export const toggleText = form(async () => {
  const rest = await ownerRestaurant();
  return textSwitch(rest.id, automationType(), 'channels');
});

export const toggleReminderText = form(async () => {
  const rest = await ownerRestaurant();
  const type = automationType();
  if (!stageFollows('reminder', type)) invalid(`The ${type} offer sends no reminder.`);
  return textSwitch(rest.id, type, 'reminderChannels');
});

export const toggleReviewText = form(async () => {
  const rest = await ownerRestaurant();
  const type = automationType();
  if (!stageFollows('review-request', type)) {
    invalid('Only the welcome offer sends review request texts.');
  }
  return textSwitch(rest.id, type, 'reviewChannels');
});
