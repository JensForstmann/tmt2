/**
 * Path of the frontend on the web server without a slash at the end, e.g. `/tmt2`. Usually empty.
 * Links and `navigate()` of the router already contain it.
 */
export const BASE_PATH = import.meta.env.BASE_URL.replace(/\/$/, '');
