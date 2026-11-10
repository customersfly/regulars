import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

// An address no page answers. Matched here, its 404 renders this group's error
// page inside the site's header and footer; unmatched, it would get the root
// error page alone. The browser's router knows pages only, so it sends an
// in-app link to an endpoint here too: a download link carries `download`
// (they all do), and any other link to an endpoint `data-sveltekit-reload`.
export const load: PageLoad = () => error(404, 'Not Found');
