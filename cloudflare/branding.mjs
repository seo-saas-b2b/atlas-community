// Public, tenant-independent metadata. No document text, titles or private IDs.
import sharp from "sharp";
const mark =
  "M7 23 14.5 8H18L25 23H21L16.1 12.2 11 23Z M14.1 23 16.1 18.5 18.2 23Z";
const ink = "#1e222b";
const icon = (size, round = true) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32"><rect width="32" height="32" rx="${round ? 8 : 0}" fill="${ink}"/><path d="${mark}" fill="#fff"/></svg>`;
const contours = Array.from(
  { length: 42 },
  (_, i) =>
    `<path d="M${554 + i * 17} -80 C${863 + i * 15} ${85 + i * 6},${425 + i * 15} ${203 + i * 4},${763 + i * 17} ${367 + i * 6} S${674 + i * 12} 659,${957 + i * 15} 740" stroke="${i % 6 === 0 ? "#416bb2" : "#a8bede"}" stroke-width="${i % 6 === 0 ? 2.8 : 1.55}" fill="none"/>`,
).join("");
const preview = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#f7f8fa"/>
  ${contours}
  <g transform="translate(82 98) scale(3.2)"><rect width="32" height="32" rx="8" fill="${ink}"/><path d="${mark}" fill="#fff"/></g>
  <g font-family="Inter, sans-serif">
    <text x="74" y="376" fill="${ink}" font-size="159" letter-spacing="-8" font-weight="700">Atlas</text>
    <text x="84" y="469" fill="#49566b" font-size="34" letter-spacing="-.8">Your workspace, on your own account</text>
    <text x="84" y="523" fill="#49566b" font-size="28">Pages, databases and scoped agent access</text>
  </g>
</svg>`;
function ico(png) {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  header[6] = header[7] = 32;
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18);
  return Buffer.concat([header, png]);
}
export async function makeBrand(origin) {
  const files = {};
  const add = (path, type, bytes) => {
    files[path] = [type, Buffer.from(bytes).toString("base64")];
  };
  const title = "Atlas Community";
  const description =
    "A private, self-hosted workspace for pages, databases and agents.";
  add("/favicon.svg", "image/svg+xml", icon(64));
  for (const size of [32, 180, 192, 512]) {
    const png = await sharp(Buffer.from(icon(size, size === 32)))
      .png()
      .toBuffer();
    add(
      size === 180 ? "/apple-touch-icon.png" : "/icon-" + size + ".png",
      "image/png",
      png,
    );
    if (size === 32) add("/favicon.ico", "image/x-icon", ico(png));
  }
  add(
    "/atlas-card.png",
    "image/png",
    await sharp(Buffer.from(preview))
      .png({ palette: true, colours: 112 })
      .toBuffer(),
  );
  add(
    "/manifest.webmanifest",
    "application/manifest+json",
    JSON.stringify({
      id: "/",
      start_url: "/",
      scope: "/",
      name: title,
      short_name: "Atlas",
      description,
      display: "standalone",
      theme_color: ink,
      background_color: "#f7f8fa",
      icons: [192, 512].map((size) => ({
        src: "/icon-" + size + ".png",
        sizes: size + "x" + size,
        type: "image/png",
        purpose: "any maskable",
      })),
    }),
  );
  function inject(page) {
    const head = `<link rel="icon" href="/favicon.ico" sizes="32x32">
  <link rel="icon" href="/icon-32.png" type="image/png" sizes="32x32">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="canonical" href="${origin}/">
  <meta name="application-name" content="Atlas">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="${"Atlas"}">
  <meta name="description" content="${description}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Atlas">
  <meta property="og:locale" content="en_GB">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:url" content="${origin}/">
  <meta property="og:image" content="${origin}/atlas-card.png">
  <meta property="og:image:secure_url" content="${origin}/atlas-card.png">
  <meta property="og:image:alt" content="Atlas · Private workspace">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${title}">
  <meta name="twitter:description" content="${description}">
  <meta name="twitter:image" content="${origin}/atlas-card.png">
  <meta name="twitter:image:alt" content="Atlas · Private workspace">`;
    return page.replace("</head>", head + "\n</head>");
  }
  return { files, inject };
}
