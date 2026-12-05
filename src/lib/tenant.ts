import { SLUG } from '../../shared/templates';

// /s/<name>/... is another business's website; everything else is the original shop.
const match = location.pathname.match(/^\/s\/([^/]+)/);
export const site = match && SLUG.test(match[1]) ? match[1] : '';
export const basename = site ? `/s/${site}` : '/';
/** Database path for this website. */
export const at = (path: string) => (site ? `tenants/${site}/${path}` : path);
