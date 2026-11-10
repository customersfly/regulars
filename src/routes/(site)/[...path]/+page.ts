import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

// An address no page answers. Matched here, its 404 renders this group's error
// page inside the site's header and footer; unmatched, it would get the root
// layout alone. The browser's router knows pages only, so it also sends an
// in-app link to an endpoint here: such a link carries `download` or
// `data-sveltekit-reload`, as every one does today.
export const load: PageLoad = () => error(404, 'Not Found');
