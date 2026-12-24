/** Replaces the Node.js module `util/types`. A browser cannot tell if an object is a proxy. */
export const isProxy = () => false;
