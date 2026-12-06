// Build step (#202): stamps the build version onto every relative module import
// in dist/ ("./api.js" becomes "./api.js?v=<version>") and onto app.js in the
// pages, so a new build never mixes with old module files in a browser cache.
// The version is the repo's, plus the short commit when git is there.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
let sha = "";
try {
  sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
} catch {
  // No git: the repo version alone.
}
const stamp = encodeURIComponent(sha ? `${version}-${sha}` : version);
const dist = new URL("./dist/", import.meta.url);

const edit = (name, change) => {
  const file = new URL(name, dist);
  writeFileSync(file, change(readFileSync(file, "utf8")));
};
for (const name of readdirSync(dist).filter((n) => n.endsWith(".js"))) {
  edit(name, (text) => text.replace(/((?:\bfrom\s+|\bimport\s*\(?\s*)"\.\/[^"?]+\.js)"/g, `$1?v=${stamp}"`));
}
for (const name of ["index.html", "history.html"]) edit(name, (text) => text.replace('src="app.js"', `src="app.js?v=${stamp}"`));
