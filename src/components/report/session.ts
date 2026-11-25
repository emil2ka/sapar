/**
 * The anonymous report session, in one place.
 *
 * Today it is the HttpOnly cookie `sapar_sid` (Path=/api), set by the server. It does not reach a
 * server on another origin (`SameSite=Lax`), so from the APK every request is a new session: a repeated
 * send would come back as 409, and without CORS the request fails before that. N1 (B) moves the session
 * to a header; then only this function changes.
 */
export function sessionRequestInit(base: string): Pick<RequestInit, "credentials" | "headers"> {
  return { credentials: base === "" ? "same-origin" : "include", headers: {} };
}
