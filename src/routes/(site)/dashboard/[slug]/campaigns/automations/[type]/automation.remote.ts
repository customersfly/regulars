import { invalid } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import * as v from 'valibot';
import { ownerForm } from '#lib/server/access.js';
import {
  AUTOMATION_POLICY,
  addOffer as addToSet,
  automationTypeOf,
  moveOffer as moveInSet,
  notSetUp,
  OFFER_FIELDS,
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
import { wanted } from '#lib/server/validation.js';

/** The page's `[type]`, validated as the load validates it. */
const automationType = () => automationTypeOf(getRequestEvent().params.type);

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

/** What every switch on the page posts: the state its user asked for. */
const SWITCH = v.object({ on: wanted });

async function textSwitch(
  restaurantId: string,
  type: AutomationType,
  column: TextSwitch,
  on: boolean
) {
  const result = await switchTexts(restaurantId, type, column, on);
  if (result.ok) return { texts: result.texts };
  if (result.reason === 'no-campaign') invalid(notSetUp(type));
  invalid(
    'This campaign is set to send by text only, so this switch cannot turn texts off. That would leave it with no way to reach anyone. Change its channels first.'
  );
}

export const saveOffer = ownerForm(
  v.object({ ...row, ...OFFER_FIELDS }),
  async (rest, { id, ...posted }) => {
    const type = automationType();
    const parsed = offerFromForm(posted);
    if ('message' in parsed) invalid(parsed.message);
    return answered(await saveInSet(rest.id, type, id, parsed.values), type);
  }
);

export const addOffer = ownerForm(v.object(OFFER_FIELDS), async (rest, posted) => {
  const type = automationType();
  const parsed = offerFromForm(posted);
  if ('message' in parsed) invalid(parsed.message);
  return answered(await addToSet(rest.id, type, parsed.values), type);
});

// The direction is posted, not the position: a stale page can name a neighbour that moved.
export const moveOffer = ownerForm(
  v.object({ ...row, direction: v.picklist(['up', 'down'], 'That is not a direction.') }),
  async (rest, { id, direction }) => {
    const type = automationType();
    return answered(await moveInSet(rest.id, type, id, direction), type);
  }
);

export const retireOffer = ownerForm(v.object(row), async (rest, { id }) => {
  const type = automationType();
  return answered(await retireFromSet(rest.id, type, id), type);
});

export const restoreOffer = ownerForm(v.object(row), async (rest, { id }) => {
  const type = automationType();
  return answered(await restoreToSet(rest.id, type, id), type);
});

export const toggle = ownerForm(SWITCH, async (rest, { on }) => {
  const type = automationType();
  const result = await switchAutomation(rest.id, type, on);
  if (result.ok) return { active: result.active };
  invalid(
    result.reason === 'always-on' ? 'The welcome offer cannot be switched off.' : notSetUp(type)
  );
});

// Referral only: no other campaign reads the column. An empty box posts nothing.
export const saveCap = ownerForm(
  v.object({ cap: v.optional(v.number()) }),
  async (rest, { cap }, issue) => {
    if (automationType() !== 'referral') {
      invalid(issue.cap('Only the referral programme has a reward limit.'));
    }
    const limit = cap ?? NaN;
    const problem = rewardCapProblem(limit);
    if (problem) invalid(issue.cap(problem));
    if (!(await setRewardCap(rest.id, limit))) invalid(issue.cap(notSetUp('referral')));
    return { capSaved: true as const };
  }
);

// Three forms rather than one taking a column name: a posted column name is
// a field somebody can post something else in.
export const toggleText = ownerForm(SWITCH, async (rest, { on }) => {
  return textSwitch(rest.id, automationType(), 'channels', on);
});

export const toggleReminderText = ownerForm(SWITCH, async (rest, { on }) => {
  const type = automationType();
  if (!stageFollows('reminder', type)) invalid(`The ${type} offer sends no reminder.`);
  return textSwitch(rest.id, type, 'reminderChannels', on);
});

export const toggleReviewText = ownerForm(SWITCH, async (rest, { on }) => {
  const type = automationType();
  if (!stageFollows('review-request', type)) {
    invalid('Only the welcome offer sends review request texts.');
  }
  return textSwitch(rest.id, type, 'reviewChannels', on);
});
