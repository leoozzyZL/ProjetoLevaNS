// Scope to the pre-launch client. Preserve cancellation by the caller.
export function boundedFetch(request: typeof fetch, timeoutMs = 15000): typeof fetch {
  return async (input, init) => {
    const upstream = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = upstream ? AbortSignal.any([deadline, upstream]) : deadline;
    const response = await request(input, { ...init, signal });
    // Auth JS v2 can normalize 401/403/404 to successful sign-out. For
    // "others" that would falsely reassure a user about remote sessions.
    if ([401, 403, 404].includes(response.status)) {
      const url = new URL(input instanceof Request ? input.url : String(input), "https://local.invalid");
      if (url.pathname.endsWith("/logout") && url.searchParams.get("scope") === "others")
        throw new Error("Remote sign-out not confirmed");
    }
    return response;
  };
}

// Capture the SDK event even if the React tree hasn't mounted yet.
// A query parameter or an ordinary restored session cannot arm this prompt.
export function recoveryListener() {
  let pending: string | null = null;
  return {
    observe(event: string, id?: string) {
      if (event === "PASSWORD_RECOVERY") pending = id ?? null;
      if (event === "SIGNED_OUT" || event === "SIGNED_IN" || event === "USER_UPDATED")
        pending = null;
    },
    consume(id?: string) {
      if (!pending || pending !== id) return false;
      pending = null;
      return true;
    },
  };
}
