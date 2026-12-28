/** The server's own explanation of a failed request, or the fallback. */
export function apiError(err: unknown, fallback: string): string {
  const detail = (err as any)?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (typeof detail?.message === 'string') return detail.message;
  // 422 from request validation: one entry per bad field
  if (Array.isArray(detail) && detail[0]?.msg) {
    const field = detail[0].loc?.filter((p: unknown) => p !== 'body').join(' ').replace(/_/g, ' ');
    return field ? `${field}: ${detail[0].msg}` : detail[0].msg;
  }
  return fallback;
}
