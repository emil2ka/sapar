/** Moves focus to an element that the next render creates. A timer, because frames stop in a hidden page. */
export function focusSoon(id: string): void {
  setTimeout(() => document.getElementById(id)?.focus(), 0);
}
