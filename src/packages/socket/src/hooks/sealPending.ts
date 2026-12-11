/** A DM whose own key or member id isn't known yet. Sending then would skip the seal and the ask, so it waits. */
export function sealPending(members: readonly object[] | null, keys: object | null | undefined, myServerUserId: string | null | undefined): boolean {
  return members !== null && (keys === undefined || !myServerUserId);
}
