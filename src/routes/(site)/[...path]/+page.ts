import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

// An address no page answers. Matched here, its 404 renders inside the site's header and
// footer; unmatched, it would get the bare root error page.
export const load: PageLoad = () => error(404, 'Not Found');
