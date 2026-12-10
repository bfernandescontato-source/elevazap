/** Storage failures happen before WhatsApp transmission and say nothing about socket health. */
export function queueFailurePolicy(message: string, code: string) {
  const storageFailure = /^storage\.createSignedUrl:/i.test(message);
  const missingMedia = code === "MEDIA_NOT_FOUND" || (storageFailure && /\bobject not found\b/i.test(message));
  const accountLookupFailure = /^queue\.account-status(?::|\s)/i.test(message);
  return {
    terminal: missingMedia,
    affectsSession: !storageFailure && !missingMedia && !accountLookupFailure,
    code: missingMedia ? "MEDIA_NOT_FOUND" : code
  };
}
