import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";

await rm("public", { recursive: true, force: true });
await mkdir("public", { recursive: true });
for (const file of ["sw.js", "styles.css", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"]) {
  await cp(file, "public/" + file);
}
await cp("js", "public/js", { recursive: true });
let html = await readFile("index.html", "utf8");
html = html.replace(
  '<script src="js/sync.js"></script>',
  '<script src="js/version.js"></script>\n<script src="js/sync.js"></script>'
);
await writeFile("public/index.html", html);
