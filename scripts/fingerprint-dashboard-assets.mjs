import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

// The checked-in bundle is edited in place despite its hash-like filename.
// Fingerprint URLs in the deployed HTML so immutable caches cannot hide updates.
export async function fingerprintDashboardAssets(publicDir) {
  const htmlPath = new URL("index.html", publicDir);
  let html = await readFile(htmlPath, "utf8");
  for (const [attribute, asset] of [["src", "assets/index-a574b316.js"], ["href", "dashboard-theme.css"]]) {
    const bytes = await readFile(new URL(asset, publicDir));
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 20);
    const pattern = new RegExp(attribute + '="/' + asset.replaceAll(".", "\\.") + '(?:\\?[^"]*)?"', "g");
    let count = 0;
    html = html.replace(pattern, () => {
      count++;
      return attribute + '="/' + asset + '?v=' + hash + '"';
    });
    if (count !== 1) throw new Error("Expected exactly one reference to " + asset);
  }
  await writeFile(htmlPath, html, "utf8");
}
