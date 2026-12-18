/** Keep server details, but replace bare HTTP transport errors with the localized action message. */
export function getErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof Error) || !error.message || /^Request failed: \d{3}$/.test(error.message)) {
    return fallback
  }
  return error.message
}
