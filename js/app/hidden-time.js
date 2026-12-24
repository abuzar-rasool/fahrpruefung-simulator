export function hiddenTime(doc, clock = () => performance.now()) {
  let sum = 0;
  let since = doc.hidden ? 0 : null;
  doc.addEventListener?.('visibilitychange', () => {
    if (doc.hidden) since ??= clock();
    else if (since !== null) {
      sum += clock() - since;
      since = null;
    }
  });
  return () => Math.round(sum + (since === null ? 0 : clock() - since));
}

export const hiddenMs = hiddenTime(document);
