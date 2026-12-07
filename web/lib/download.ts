/** Hand the learner a text as a file. The browser saves it; nothing is sent anywhere. */
export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Not at once: some browsers have not started reading the file yet.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
