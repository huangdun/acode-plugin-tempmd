const fs = require("node:fs");
const path = require("node:path");
const JSZip = require("jszip");

const root = __dirname;
const manifest = JSON.parse(fs.readFileSync(path.join(root, "plugin.json"), "utf8"));
const zip = new JSZip();

for (const filename of ["icon.png", "plugin.json", "readme.md", "changelog.md", "LICENSE"]) {
  zip.file(filename, fs.readFileSync(path.join(root, filename)));
}
zip.file("main.js", fs.readFileSync(path.join(root, "dist/main.js")));

zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }).then((content) => {
  fs.writeFileSync(path.join(root, "plugin.zip"), content);
  console.log(`plugin.zip written for ${manifest.id}@${manifest.version}`);
});
