// Some Worker runtimes expose the native typed-array method. Narrow the
// constructor first so the same module also checks against older Worker libs.
export function decodeBase64(value) {
  if (
    "fromBase64" in Uint8Array &&
    typeof Uint8Array.fromBase64 === "function"
  )
    return Uint8Array.fromBase64(value);
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
