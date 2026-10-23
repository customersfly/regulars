import { resolveProspect } from '#lib/components/pitch/prospects.js';
import type { PageLoad } from './$types';

/**
 * `/pitch?for=<slug>` resolves a prospect profile once, here, and the slides
 * take it as a prop — no slide reads the URL itself. An unrecognised value is
 * still carried through verbatim so the title slide can say "Prepared for"
 * whatever was typed, which is all `?for=` used to do.
 */
export const load: PageLoad = ({ url }) => {
  const preparedFor = url.searchParams.get('for');
  return { preparedFor, prospect: resolveProspect(preparedFor) };
};
