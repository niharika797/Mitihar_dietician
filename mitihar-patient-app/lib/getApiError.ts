/**
 * Normalises a FastAPI error response into a display-safe string.
 *
 * FastAPI `detail` can be:
 *   - string  → simple HTTP exception
 *   - array   → Pydantic v2 validation errors: [{type, loc, msg, input, ctx}]
 *   - object  → custom error shapes
 */
export function getApiError(err: unknown, fallback = "Something went wrong. Please try again."): string {
  // The request never got an answer: axios would say "Network Error" or "timeout of 30000ms exceeded"
  if ((err as any)?.isAxiosError && !(err as any).response) {
    return "Can't reach the server. Check your internet connection and try again.";
  }

  // Plain JS/TS Error thrown before the network call (e.g. toPayload() validation)
  if (err instanceof Error && !(err as any).response) {
    return err.message || fallback;
  }

  const detail = (err as any)?.response?.data?.detail;

  if (!detail) return fallback;

  if (typeof detail === "string") return detail;

  if (Array.isArray(detail)) {
    // Pydantic v2: each item has a human-readable "msg" field
    const msgs = detail
      .map((e: any) => {
        if (typeof e === "string") return e;
        if (e?.msg) return String(e.msg);
        return null;
      })
      .filter(Boolean);
    return msgs.length > 0 ? msgs.join(". ") : fallback;
  }

  if (typeof detail === "object") {
    return (detail as any)?.msg ?? (detail as any)?.message ?? fallback;
  }

  return fallback;
}
