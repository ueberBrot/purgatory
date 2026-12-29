import { createHash } from "node:crypto";
import { once } from "node:events";
import { globSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

interface Manifest {
  name: string;
  version: string;
}

const packages = path.join(import.meta.dirname, "../packages");

const isManifest = (value: unknown): value is Manifest =>
  value instanceof Object && "name" in value && "version" in value;

export const manifestOf = (folder: string) => {
  const manifest: unknown = JSON.parse(
    readFileSync(path.join(packages, folder, "package.json"), "utf-8")
  );

  if (!isManifest(manifest)) {
    throw new Error(`${folder} is no package`);
  }

  return manifest;
};

export const startRegistry = async (tarballs: string) => {
  const downloads: string[] = [];
  const present = new Set(readdirSync(tarballs));

  const folders = globSync("*/package.json", { cwd: packages }).map((file) =>
    path.dirname(file)
  );

  const manifests = folders.map((folder) => {
    const manifest = manifestOf(folder);
    const file = `ueberbrot-${folder}-${manifest.version}.tgz`;

    const bytes = present.has(file)
      ? readFileSync(path.join(tarballs, file))
      : Buffer.from("");

    return { bytes, file, folder, manifest };
  });

  const server = createServer((request, response) => {
    const wanted = decodeURIComponent(request.url ?? "").slice(1);
    const tarball = manifests.find(({ file }) => file === wanted);

    if (tarball !== undefined) {
      downloads.push(tarball.folder);
      response.end(tarball.bytes);

      return;
    }

    const found = manifests.find(({ manifest }) => manifest.name === wanted);

    if (found === undefined) {
      response.writeHead(404).end("{}");

      return;
    }

    const { bytes, file, manifest } = found;
    const hash = createHash("sha512").update(bytes).digest("base64");

    const dist = {
      integrity: `sha512-${hash}`,
      tarball: `http://${request.headers.host ?? ""}/${file}`,
    };

    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        "dist-tags": { latest: manifest.version },
        name: manifest.name,
        versions: { [manifest.version]: { ...manifest, dist } },
      })
    );
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const port = address instanceof Object ? address.port : 0;

  return {
    downloads,
    stop: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
    url: `http://127.0.0.1:${port}/`,
  };
};

export type Registry = Awaited<ReturnType<typeof startRegistry>>;
