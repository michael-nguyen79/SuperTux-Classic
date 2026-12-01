import {
  cp,
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import {
  releaseContext,
  prepareProject,
  prepareTitleScene,
  webPreset,
  adaptHtml,
} from "./build-lib.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const sourceRoot = path.join(root, "SourceCode");
const context = releaseContext(process.env);
const godot = process.env.GODOT_BIN;
if (!godot || !path.isAbsolute(godot))
  throw new Error(
    "GODOT_BIN must be an absolute Godot 3.6.2 editor path with matching installed templates",
  );
const version = execFileSync(godot, ["--version"], { encoding: "utf8" });
if (!/^3\.6\.2\.stable\./m.test(version))
  throw new Error(`Expected Godot 3.6.2 stable, got ${version.trim()}`);
const sha = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: root,
  encoding: "utf8",
}).trim();
if (context.releaseId && !context.releaseId.startsWith(`${sha}-`))
  throw new Error(
    "GAME_RELEASE_ID SHA must match the checked-out source revision",
  );
const output = path.join(root, "dist");
const scratch = await mkdtemp(
  path.join(tmpdir(), "funnygames-supertux-classic-"),
);
const staged = path.join(scratch, "project");
try {
  await cp(sourceRoot, staged, {
    recursive: true,
    filter: (source) =>
      ![
        ".git",
        ".import",
        ".godot",
        ".funnygames",
        "dist",
        "export",
        "Exports",
        "android",
        "linux",
        ".github",
      ].includes(path.basename(source)),
  });
  await writeFile(
    path.join(staged, "project.godot"),
    prepareProject(await readFile(path.join(staged, "project.godot"), "utf8")),
  );
  await writeFile(path.join(staged, "export_presets.cfg"), webPreset);

  const titlePath = path.join(staged, "scenes/menus/TitleScreen.tscn");
  await writeFile(
    titlePath,
    prepareTitleScene(await readFile(titlePath, "utf8")),
  );
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  for (const args of [
    ["--export", "FunnyGames R2 Web", path.join(output, "index.html")],
  ]) {
    const result = spawnSync(
      godot,
      ["--no-window", "--audio-driver", "Dummy", "--path", staged, ...args],
      { stdio: "inherit", timeout: 300000 },
    );
    if (result.error || result.status !== 0)
      throw (
        result.error || new Error(`Godot ${args[0]} exited ${result.status}`)
      );
  }
  for (const name of ["index.html", "index.js", "index.wasm", "index.pck"])
    await readFile(path.join(output, name));
  const files = await readdir(output);
  if (files.some((name) => /service|worker|offline|manifest/i.test(name)))
    throw new Error("Unexpected service worker/thread/PWA output");
  const html = await readFile(path.join(output, "index.html"), "utf8");
  if (/serviceWorker|service_worker|pthread/.test(html))
    throw new Error("Unexpected service worker or threaded shell");
  await writeFile(path.join(output, "index.html"), adaptHtml(html, context));
  await cp(
    path.join(root, ".funnygames/licenses"),
    path.join(output, "licenses"),
    { recursive: true },
  );
  await cp(
    path.join(root, "LICENSE"),
    path.join(output, "licenses/PROJECT-GPL-3.0.txt"),
  );
  await cp(
    path.join(root, "README.md"),
    path.join(output, "licenses/PROJECT-README.md"),
  );
  await cp(
    path.join(root, "Media/README.md"),
    path.join(output, "licenses/ASSET-SOURCES.md"),
  );
  await cp(
    path.join(root, "PRIVACYPOLICY.md"),
    path.join(output, "licenses/PRIVACYPOLICY.md"),
  );
  await cp(
    path.join(root, "SourceCode/scenes/menus/CreditsText.tscn"),
    path.join(output, "licenses/PROJECT-AND-ASSET-CREDITS.tscn"),
  );
  const origin = execFileSync("git", ["remote", "get-url", "origin"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  const repo = origin
    .replace(/^git@github.com:/, "https://github.com/")
    .replace(/\.git$/, "");
  if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo))
    throw new Error("Expected a public GitHub source repository");
  await writeFile(
    path.join(output, "licenses/SOURCE.txt"),
    `SuperTux Classic\nExact corresponding source revision: ${repo}/tree/${sha}\nComplete source archive: ${repo}/archive/${sha}.tar.gz\nBuild adapter: .funnygames/build.mjs\nBuild instructions: ${repo}/blob/${sha}/.funnygames/README.md\nEngine: Godot 3.6.2 stable (regular single-thread HTML5, GLES3/WebGL2)\n`,
  );
  const licenseFiles = (await readdir(path.join(output, "licenses"))).sort();
  await writeFile(
    path.join(output, "licenses.html"),
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>SuperTux Classic — Licenses and source</title><style>body{max-width:56rem;margin:3rem auto;padding:0 1rem;font:18px/1.5 system-ui}a{color:#1260a0}</style><h1>SuperTux Classic</h1><p>Project, asset, and Godot Engine notices are preserved below. Exact source revision and build instructions are in SOURCE.txt.</p><ul>${licenseFiles.map((name) => `<li><a href="licenses/${name}">${name}</a></li>`).join("")}</ul><p><a href="index.html">Return to game</a></p></html>`,
  );
  console.log(
    `Built supertux-classic at ${context.basePath}: ${files.join(", ")}`,
  );
} finally {
  await rm(scratch, { recursive: true, force: true });
}
