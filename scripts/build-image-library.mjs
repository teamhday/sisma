import { readdir, writeFile } from "node:fs/promises";

const directory = new URL("../public/Content/Images/", import.meta.url);
const output = new URL("../public/admin/site-images.json", import.meta.url);
const supported = /\.(?:avif|gif|jpe?g|png|svg|webp)$/i;
const images = [];

async function collect(folder, segments = []) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = [...segments, entry.name];
    if (entry.isDirectory()) {
      await collect(new URL(encodeURIComponent(entry.name) + "/", folder), path);
    } else if (entry.isFile() && supported.test(entry.name)) {
      images.push({
        name: entry.name,
        url: "/Content/Images/" + path.map(encodeURIComponent).join("/")
      });
    }
  }
}

await collect(directory);
images.sort((a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0);
await writeFile(output, "[\n" + images.map((image) => "  " + JSON.stringify(image)).join(",\n") + "\n]\n");
