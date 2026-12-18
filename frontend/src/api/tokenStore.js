// The access token lives only in this module's memory: never localStorage, never a cookie, never React state.
// A page reload clears it; the HttpOnly refresh cookie then restores the session (see api/auth.js).
let accessToken = null;

export const tokenStore = {
  get: () => accessToken,
  set: (token) => { accessToken = token; },
  clear: () => { accessToken = null; },
};
