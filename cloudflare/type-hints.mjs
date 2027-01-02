// Apply type documentation to the bundled JOSE 6.3.1 output only. All anchors
// are required to match once, so a dependency or bundler change fails closed.
export function annotateBundledJose(source) {
  const unique = (needle) => {
    const i = source.indexOf(needle);
    if (i < 0 || source.indexOf(needle, i + 1) >= 0)
      throw Error(`JOSE type hint anchor missing or ambiguous: ${needle}`);
    return i;
  };
  const replace = (needle, replacement) => {
    const i = unique(needle);
    source = source.slice(0, i) + replacement + source.slice(i + needle.length);
  };
  const proto =
    '/** @type {Uint8Array & {toBase64?: (options?: {alphabet?: "base64" | "base64url", omitPadding?: boolean}) => string}} */ (Uint8Array.prototype)';
  const base64 =
    '/** @type {Uint8ArrayConstructor & {fromBase64?: (input: string, options?: {alphabet?: "base64" | "base64url", lastChunkHandling?: "loose" | "strict" | "stop-before-partial"}) => Uint8Array}} */ (Uint8Array)';
  const error =
    "/** @type {ErrorConstructor & {captureStackTrace?: (target: object, constructorOpt?: Function) => void}} */ (Error)";
  replace("Uint8Array.prototype.toBase64", `(${proto}).toBase64`);
  const from = "if(Uint8Array.fromBase64)return Uint8Array.fromBase64(";
  const position = unique(from);
  if (!source.slice(position, position + 400).includes("Invalid base64url"))
    throw Error("JOSE base64 decoder anchor changed");
  replace(from, `if((${base64}).fromBase64)return (${base64}).fromBase64(`);
  // Some older Workers editor declarations require ignoreBOM. Match the
  // optional flag in the pinned Worker definitions without changing decoding.
  replace(
    'new TextDecoder("utf-8",{fatal:!0})',
    'new (/** @type {new (label: string, options: {fatal: boolean, ignoreBOM?: boolean}) => TextDecoder} */ (TextDecoder))("utf-8",{fatal:!0})',
  );
  const capture = "Error.captureStackTrace?.(this,this.constructor)";
  const cap = unique(capture),
    joseError = unique('static code="ERR_JOSE_GENERIC"');
  if (cap < joseError || cap - joseError > 350)
    throw Error("JOSE Error anchor changed");
  replace(capture, `(${error}).captureStackTrace?.(this,this.constructor)`);
  const marker = unique(
    "JWS Protected and JWS Unprotected Header Parameter names must be disjoint",
  );
  const start = source.lastIndexOf("async function ", marker);
  if (start < 0 || marker - start > 350)
    throw Error("JOSE verify function anchor changed");
  const head = /^async function [$\w]+\((?:[$\w]+,){4}[$\w]+\)\{/.exec(
    source.slice(start),
  );
  if (!head) throw Error("JOSE verify function signature changed");
  const doc =
    "\n/** @returns {Promise<[{payload: Uint8Array, protectedHeader?: object, unprotectedHeader?: object, key?: CryptoKey | Uint8Array}, boolean]>} */\n";
  source = source.slice(0, start) + doc + source.slice(start);
  // ES2020 JS checking requires super to be a standalone statement. Split only
  // the three known JOSE constructors; commas in later expressions stay intact.
  for (const code of [
    "ERR_JOSE_GENERIC",
    "ERR_JWT_CLAIM_VALIDATION_FAILED",
    "ERR_JWT_EXPIRED",
  ]) {
    const marker = unique(`static code="${code}"`);
    const segment = source.slice(marker, marker + 450);
    const m = /constructor\([^)]*\)\{super\([^)]*\),/.exec(segment);
    const nextClass = segment.indexOf("static code=", 1);
    if (!m || (nextClass >= 0 && nextClass < m.index))
      throw Error(`JOSE constructor shape changed: ${code}`);
    const comma = marker + m.index + m[0].length - 1;
    source = source.slice(0, comma) + ";" + source.slice(comma + 1);
  }
  return source;
}
