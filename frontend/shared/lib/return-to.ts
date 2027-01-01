// Where an order page sends the user after saving: the `?returnTo=` in the address, if it is a
// path inside this app (never another site). Read in an event handler, not during render.
export function returnToFromLocation(fallback: string): string {
  const value = new URLSearchParams(window.location.search).get("returnTo");
  return value && /^\/(?!\/)[\w\-/?=&.%]*$/.test(value) ? value : fallback;
}
