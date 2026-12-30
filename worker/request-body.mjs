// Read only up to the accepted number of wire bytes. Content-Length is
// optional on streamed POSTs, so both JSON APIs count actual chunks too.
export async function boundedText(request, limit) {
  function tooLarge() {
    throw Object.assign(new Error("Request too large."), { status: 413 });
  }
  if (Number(request.headers.get("Content-Length")) > limit) tooLarge();
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > limit) {
        reader.cancel().catch(() => {});
        tooLarge();
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
