/** Hands a JSON document to the browser as a file download. */
export function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  link.rel = "noopener";

  document.body.append(link);
  link.click();
  link.remove();

  // After the click has been handled; revoking at once can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** expense-tracking-export-2026-12-11.json */
export function exportFilename(now: Date = new Date()): string {
  return `expense-tracking-export-${now.toISOString().slice(0, 10)}.json`;
}
