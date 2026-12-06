import { execFileSync } from "node:child_process";
// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { emitGuideAssets } from "./scripts/emit-guide-assets.ts";
import { emitBrAssetHashes, emitFpsAssetHashes } from "./scripts/emit-br-asset-hashes.ts";

const DEV_WASM = "\0dev-wasm-module:";
// One id per build (src/lib/build-freshness.ts): baked into the client and published at
// /build.json, so a page left open across a deploy can tell and reload itself. Made once per
// process, so every build in it (client and server) agrees with the file.
const BUILD_ID = `${Date.now().toString(36)}-${createHash("sha256").update(String(Math.random())).digest("hex").slice(0, 8)}`;
let serving = false;

export default defineConfig({
  vite: {
    // Tie the development optimizer's cache to the lockfile npm ci installs from, so stale
    // Router exports cannot survive an update.
    cacheDir:
      ".wrangler/vite-" +
      createHash("sha256")
        .update(readFileSync(new URL("./package-lock.json", import.meta.url)))
        .digest("hex")
        .slice(0, 12),
    server: { watch: { ignored: ["**/.wrangler/**", "**/test-results/**", "**/.output/**"] } },
    // Four chunks whose names outlive a deploy. A chunk's file name is a hash of its content and
    // of the names of the chunks it imports. Every build bakes its own id into the client
    // (BUILD_ID above) and the entry names every lazy route, so each deploy renames the entry
    // and, with it, every chunk that imports the entry: 81 of the 208 files, 84% of the script
    // and style bytes, when the same tree was built twice (measured 2026-11-30). Whatever sits
    // in a renamed chunk is downloaded again by every returning visitor, changed or not. These
    // four import nothing of the app, so each keeps its name, and its place in the browser's
    // cache (/assets/* is immutable), until its own content changes:
    //   br-world-tables   the island's baked tables (src/lib/fps/br/*.json: the bullet fill, the
    //                     window panes, the furniture sites, the places' plans). 1 MB, 345 kB
    //                     compressed. They were inside the Battle Royale script.
    //   three-core, three three.js, its two build files. 650 kB, 163 kB compressed. The automatic
    //                     chunking had each inside a chunk of game code. The addons stay where
    //                     they were: the Battle Royale's own are not for the other modes to load.
    //   react             react, react-dom and the scheduler. 219 kB, 67 kB compressed, on every
    //                     page. react-dom was inside the entry.
    // No page loads more than before, or later: each is fetched beside the chunk that needs it
    // (the page's preload links, a lazy import's preload list). After a deploy a returning
    // visitor downloads 62 kB less on an ordinary page, and half a megabyte less on the way into
    // a Battle Royale match (934 kB before, 436 kB now; all compressed).
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                groups: [
                  {
                    name: "br-world-tables",
                    test: /[\\/]src[\\/]lib[\\/]fps[\\/]br[\\/][\w-]+\.json$/,
                  },
                  {
                    name: "three-core",
                    test: /[\\/]node_modules[\\/]three[\\/]build[\\/]three\.core\.js$/,
                  },
                  {
                    name: "three",
                    test: /[\\/]node_modules[\\/]three[\\/]build[\\/]three\.module\.js$/,
                  },
                  {
                    name: "react",
                    test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                  },
                ],
              },
            },
          },
        },
      },
    },
    plugins: [
      {
        // The island's big baked tables (src/lib/fps/br/world-tables.ts) as files of their own
        // in the browser build: its world-tables.client.ts downloads them with the world
        // instead of carrying 1.5 MB in the game's script (frontend audit M9, 2026-12-06).
        // The server, tests and tools keep them built in.
        name: "br-world-tables",
        enforce: "pre",
        async resolveId(id, importer) {
          if (this.environment?.name !== "client" || id !== "./world-tables") return null;
          if (!importer || !/[\\/]src[\\/]lib[\\/]fps[\\/]br[\\/]/.test(importer)) return null;
          return this.resolve("./world-tables.client", importer, { skipSelf: true });
        },
      },
      {
        name: "require-browser-supabase-config",
        configResolved(config) {
          if (config.command !== "build") return;
          const missing = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"].filter(
            (name) => !config.env[name]?.trim(),
          );
          if (missing.length)
            throw new Error(
              `Browser build requires ${missing.join(", ")}. Load the intended environment before building; Worker runtime variables cannot configure an already-built browser bundle.`,
            );
        },
      },
      {
        name: "build-id",
        config(_config, { command }) {
          const file = new URL("./public/build.json", import.meta.url);
          if (command !== "build") {
            rmSync(file, { force: true });
            return undefined;
          }
          writeFileSync(file, JSON.stringify({ id: BUILD_ID }));
          return { define: { __APP_BUILD__: JSON.stringify(BUILD_ID) } };
        },
      },
      {
        name: "guide-bodies",
        async config() {
          await emitGuideAssets();
        },
      },
      {
        // What is deployed under public/fps/br, by content: a Battle Royale match then reuses
        // the browser's stored copy of every file that is still the deployed one, instead of
        // asking the server about each of ~2,900 files (src/lib/fps/br/asset-download.ts).
        // Builds only (which also tells the game there is a list to ask for); a development
        // server removes a leftover list.
        name: "br-asset-hashes",
        config(_config, { command }) {
          if (command === "build")
            execFileSync(process.execPath, ["scripts/br/bake-server-world.mjs"], {
              stdio: "inherit",
            });
          // Iron Peak Mines' rock (a cached bake): the client streams it, in development too.
          execFileSync(process.execPath, ["scripts/br/bake-mine.mjs"], { stdio: "inherit" });
          emitBrAssetHashes(command === "build");
          // And the other modes' files (src/lib/fps/asset-cache.ts), the same way.
          emitFpsAssetHashes(command === "build");
          return command === "build"
            ? { define: { __BR_ASSET_HASHES__: "true", __FPS_ASSET_HASHES__: "true" } }
            : undefined;
        },
      },
      {
        // Avatar codecs import precompiled WebAssembly (`*.wasm?module`). In builds Vite
        // leaves them as imports and Nitro's WASM support turns them into Worker wasm
        // modules; the Node dev server compiles them from disk instead.
        name: "wasm-modules",
        enforce: "pre",
        configResolved(config) {
          serving = config.command === "serve";
        },
        async resolveId(id, importer) {
          if (!/\.wasm\?module$/.test(id)) return null;
          const file = await this.resolve(id.slice(0, -"?module".length), importer, {
            skipSelf: true,
          });
          if (!file) return null;
          const path = file.id.replace(/\\/g, "/");
          return serving ? DEV_WASM + path : { id: `${path}?module`, external: true };
        },
        load(id) {
          if (!id.startsWith(DEV_WASM)) return null;
          const path = JSON.stringify(id.slice(DEV_WASM.length));
          return `import { readFileSync, rmSync, writeFileSync } from "node:fs";\nexport default new WebAssembly.Module(readFileSync(${path}));`;
        },
      },
    ],
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
