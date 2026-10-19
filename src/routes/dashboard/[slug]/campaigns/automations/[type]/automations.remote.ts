import * as v from 'valibot';
import { invalid } from '@sveltejs/kit';
import { form } from '$app/server';
import { ownerRestaurant } from '#lib/server/access.js';
import {
  AUTOMATION_POLICY,
  AUTOMATION_TYPES,
  addOffer as addToSet,
  moveOffer as moveInSet,
  notSetUp,
  restoreOffer as restoreToSet,
  retireOffer as retireFromSet,
  saveOffer as saveInSet,
  switchAutomation,
  switchTexts,
  type AutomationType,
  type OfferSetResult,
  type OfferSetFailure,
  type TextSwitch
} from '#lib/server/automations.js';
import { offerEntries } from '#lib/server/offer-schema.js';
import { rewardCapProblem, setRewardCap } from '#lib/server/referrals.js';
import { stageFollows } from '#lib/server/stages.js';

/**
 * An automation's writes: its offer set, its switches and the referral's
 * reward limit. Every form carries the restaurant's slug and the automation's
 * type as hidden fields; the slug is re-authorized through `ownerRestaurant`
 * (the hook leaves remote calls to the function) and every writer is addressed by
 * restaurant and type, so a posted id can only match that restaurant's set.
 */

const automation = {
  slug: v.string(),
  type: v.picklist(AUTOMATION_TYPES, 'There is no automation of that kind.')
};

/** An offer row's identity, scoped by the restaurant's own automation in every writer. */
const row = { ...automation, templateId: v.string() };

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

/** An offer-set writer's answer: a success, or its refusal about the form as a whole. */
function answered(result: OfferSetResult, type: AutomationType) {
  if (!result.ok) invalid(OFFER_SET_MESSAGES[result.reason](type));
  return { ok: true as const };
}

export const saveOffer = form(
  v.object({ ...row, ...offerEntries }),
  async ({ slug, type, templateId, ...values }) => {
    const rest = await ownerRestaurant(slug);
    return answered(await saveInSet(rest.id, type, templateId, values), type);
  }
);

export const addOffer = form(
  v.object({ ...automation, ...offerEntries }),
  async ({ slug, type, ...values }) => {
    const rest = await ownerRestaurant(slug);
    return answered(await addToSet(rest.id, type, values), type);
  }
);

/**
 * The direction is posted, not the position: a stale page can name a
 * neighbour that moved. The row's two submit buttons each carry one.
 */
export const moveOffer = form(
  v.object({ ...row, direction: v.picklist(['up', 'down'], 'That is not a direction.') }),
  async ({ slug, type, templateId, direction }) => {
    const rest = await ownerRestaurant(slug);
    return answered(await moveInSet(rest.id, type, templateId, direction), type);
  }
);

export const retireOffer = form(v.object(row), async ({ slug, type, templateId }) => {
  const rest = await ownerRestaurant(slug);
  return answered(await retireFromSet(rest.id, type, templateId), type);
});

export const restoreOffer = form(v.object(row), async ({ slug, type, templateId }) => {
  const rest = await ownerRestaurant(slug);
  return answered(await restoreToSet(rest.id, type, templateId), type);
});

/** On or off from the stored state, so a stale page cannot flip it the wrong way. */
export const toggle = form(v.object(automation), async ({ slug, type }) => {
  const rest = await ownerRestaurant(slug);
  const result = await switchAutomation(rest.id, type);
  if (result.ok) return { active: result.active };
  invalid(
    result.reason === 'always-on' ? 'The welcome offer cannot be switched off.' : notSetUp(type)
  );
});

/**
 * Referral only: no other campaign reads the column. The number input posts a
 * number, or nothing when it is empty; every refusal is `rewardCapProblem`'s.
 */
const capProblem = () => rewardCapProblem(Number.NaN) ?? '';

export const saveCap = form(
  v.object({ ...automation, cap: v.optional(v.number(capProblem)) }),
  async ({ slug, type, cap = Number.NaN }, issue) => {
    const rest = await ownerRestaurant(slug);
    if (type !== 'referral') invalid('Only the referral programme has a reward limit.');
    const problem = rewardCapProblem(cap);
    if (problem) invalid(issue.cap(problem));
    if (!(await setRewardCap(rest.id, cap))) invalid(notSetUp('referral'));
    return { saved: true as const };
  }
);

/** Flips one of the automation's texts; the server reads the stored column, so nothing is posted. */
async function textSwitch(restaurantId: string, type: AutomationType, column: TextSwitch) {
  const result = await switchTexts(restaurantId, type, column);
  if (result.ok) return { texts: result.texts };
  invalid(
    result.reason === 'no-campaign'
      ? notSetUp(type)
      : 'This campaign is set to send by text only, so this switch cannot turn texts off. That would leave it with no way to reach anyone. Change its channels first.'
  );
}

// Three forms rather than one taking a column name: a posted column name is a
// field somebody can post something else in.
export const toggleText = form(v.object(automation), async ({ slug, type }) => {
  const rest = await ownerRestaurant(slug);
  return textSwitch(rest.id, type, 'channels');
});

export const toggleReminderText = form(v.object(automation), async ({ slug, type }) => {
  const rest = await ownerRestaurant(slug);
  if (!stageFollows('reminder', type)) invalid(`The ${type} offer sends no reminder.`);
  return textSwitch(rest.id, type, 'reminderChannels');
});

export const toggleReviewText = form(v.object(automation), async ({ slug, type }) => {
  const rest = await ownerRestaurant(slug);
  if (!stageFollows('review-request', type)) {
    invalid('Only the welcome offer sends review request texts.');
  }
  return textSwitch(rest.id, type, 'reviewChannels');
});
