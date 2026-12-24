/** Replaces backend/src/debugLog.ts: there are no files in the browser. */

const ignore = () => undefined;

export const open: (matchId: string, logSecret: string) => void = ignore;
export const close: (matchId: string) => void = ignore;
export const writeGameLines: (matchId: string, logSecret: string, body: string) => void = ignore;
export const writeMatchMessage: (matchId: string, msg: string) => void = ignore;
