import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { runInNewContext } from "node:vm";
const adapterUrl = new URL("./build-lib.mjs", import.meta.url);
const available = await access(adapterUrl).then(
  () => true,
  () => false,
);
test("web adapter exists", () =>
  assert.ok(available, "missing release web adapter"));
if (available) {
  const { releaseContext, prepareProject, webPreset, adaptHtml } = await import(
    adapterUrl
  );
  const release = "a".repeat(40) + "-123-1";
  test("requires a paired immutable release ID and matching base path", () => {
    assert.deepEqual(releaseContext({}), { releaseId: null, basePath: "./" });
    assert.deepEqual(
      releaseContext({
        GAME_RELEASE_ID: release,
        GAME_BASE_PATH: `/releases/${release}/`,
      }),
      { releaseId: release, basePath: `/releases/${release}/` },
    );
    for (const env of [
      { GAME_RELEASE_ID: release },
      { GAME_BASE_PATH: "/" },
      { GAME_RELEASE_ID: "latest", GAME_BASE_PATH: "/releases/latest/" },
      { GAME_RELEASE_ID: release, GAME_BASE_PATH: "/different/" },
    ])
      assert.throws(() => releaseContext(env));
  });
  test("web export keeps save identity and changes only temporary rendering/plugin settings", async () => {
    const source = await readFile(
      new URL("../SourceCode/project.godot", import.meta.url),
      "utf8",
    );
    const adapted = prepareProject(source);
    for (const line of source
      .split("\n")
      .filter((line) =>
        /^(config\/(name|use_custom_user_dir|custom_user_dir_name|project_settings_override)|run\/main_scene)=/.test(
          line,
        ),
      ))
      assert.ok(adapted.includes(line), `lost save/startup identity: ${line}`);
    assert.match(adapted, /vram_compression\/import_etc=true/);
    assert.match(adapted, /quality\/driver\/driver_name="GLES3"/);
    assert.match(webPreset, /variant\/export_type=0/);
    assert.match(webPreset, /progressive_web_app\/enabled=false/);
    assert.match(webPreset, /platform="HTML5"/);
    if ("supertux-classic" === "rota") {
      assert.doesNotMatch(adapted, /"language": "NativeScript"/);
      assert.doesNotMatch(adapted, /res:\/\/addons\/steam_api/);
      assert.match(adapted, /Steam="\*res:\/\/web_steam_stub.gd"/);
    }
  });
  test("HTML runtime resolves assets within the release and keeps the engine persistent mount", () => {
    const html = adaptHtml(
      "<html><head><title>Game</title></head><body><canvas></canvas></body></html>",
      { basePath: `/releases/${release}/` },
    );
    assert.match(html, new RegExp(`<base href="/releases/${release}/">`));
    assert.doesNotMatch(html, /href="licenses.html"/);
    assert.doesNotMatch(html, /persistentPaths|serviceWorker|https?:/);
  });
}

test("WebGL2 uses the efficient flat-shading convention before Godot receives the context", async () => {
  const { adaptHtml } = await import(adapterUrl);
  for (const [type, supported] of [["webgl2", true], ["webgl2", false], ["webgl", true]]) {
    let convention = "last";
    let extensionRequests = 0;
    const ext = {
      FIRST_VERTEX_CONVENTION_WEBGL: "first",
      provokingVertexWEBGL(value) { convention = value; },
    };
    const gl = { getExtension(name) {
      assert.equal(name, "WEBGL_provoking_vertex");
      extensionRequests++;
      return supported ? ext : null;
    } };
    const options = { alpha: false };
    const canvas = { getContext(receivedType, receivedOptions) {
      assert.equal(this, canvas);
      assert.equal(receivedType, type);
      assert.equal(receivedOptions, options);
      return gl;
    } };
    let initialized = false;
    const html = adaptHtml('<html><head></head><body><canvas id="canvas"></canvas><script>const GODOT_CONFIG = {}; var engine = new Engine(GODOT_CONFIG);</script></body></html>', {basePath:"./"});
    for (const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) runInNewContext(script[1], {
      document: { getElementById(id) { assert.equal(id, "canvas"); return canvas; } },
      Engine: class { constructor() {
        assert.equal(canvas.getContext(type, options), gl);
        assert.equal(convention, type === "webgl2" && supported ? "first" : "last");
        canvas.getContext(type, options);
        initialized = true;
      } },
    });
    assert.ok(initialized);
    assert.equal(extensionRequests, type === "webgl2" ? 1 : 0);
  }
});

test("web title starts with a plain button and retains the title handler", async () => {
  const { prepareTitleScene } = await import(adapterUrl);
  const source = await readFile(
    new URL("../SourceCode/scenes/menus/TitleScreen.tscn", import.meta.url),
    "utf8",
  );
  const adapted = prepareTitleScene(source);
  assert.match(
    adapted,
    /\[node name="StartGame" type="Button" parent="TitleContent\/Menu\/VBoxContainer"\]/,
  );
  assert.match(adapted, /method="_on_StartGame_pressed"/);
  assert.doesNotMatch(adapted, /WorldButton.tscn/);
});


// A real child process deliberately exits zero after writing all expected files.
// Godot 3 can do this for script errors, so process status/files alone are unsafe.
async function diagnosticFixture(t, diagnostic, warmupOnly = false) {
  const { cp, mkdir, mkdtemp, rm, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { execFileSync, spawnSync } = await import('node:child_process');
  const directory = await mkdtemp(path.join(tmpdir(), 'fg-godot-diagnostic-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const repo = path.join(directory, 'repo');
  await mkdir(repo);
  await cp(fileURLToPath(new URL('./', import.meta.url)), path.join(repo, '.funnygames'), { recursive: true });
  const id = 'supertux-classic';
  const files = {
    'project.godot': 'config_version=4\n[rendering]\n',
    'SourceCode/project.godot': 'config_version=4\n[rendering]\n',
    'src/shader/inset_shadow.gdshader': 'shader_type canvas_item;\n',
    'src/shader/radial_blur_guy.gdshader': 'shader_type canvas_item;\n',
    'src/autoload/Shared.gd': 'extends Node\nfunc store_page():\n\tpass\n',
    'src/menu/MenuTitle.tscn': 'original credits\n',
    'src/menu/StartMenu.tscn': 'original credits\n',
    'SourceCode/scenes/menus/TitleScreen.tscn': '[gd_scene format=2]\n',
    'SourceCode/scenes/menus/CreditsText.tscn': 'original credits\n',
    'addons/steam_api/LICENSE': 'original addon license\n',
    'LICENSE': 'original project license\n',
    'UNLICENSE': 'original project license\n',
    'README.md': 'original project readme\n',
    'readme.md': 'original project readme\n',
    'Media/README.md': 'original asset notices\n',
    'PRIVACYPOLICY.md': 'original privacy policy\n',
  };
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(repo, name)), { recursive: true });
    await writeFile(path.join(repo, name), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: repo });
  execFileSync('git', ['add', '.'], { cwd: repo });
  execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture'], { cwd: repo });
  execFileSync('git', ['remote', 'add', 'origin', `https://github.com/michael-nguyen79/${id}`], { cwd: repo });
  const engine = path.join(directory, 'godot-fixture');
  await writeFile(engine, `#!/usr/bin/env node\nconst fs=require('node:fs'),path=require('node:path');\nconst args=process.argv.slice(2);\nif(args.includes('--version')){console.log('3.6.2.stable.official.3cd3caab6');process.exit(0)}\nconst warmup=args.includes('--export-pack');\nfs.appendFileSync(${JSON.stringify(path.join(directory, 'phases.txt'))},warmup?'warmup\\n':'final\\n');\nconst target=args.at(-1);\nfs.mkdirSync(path.dirname(target),{recursive:true});\nif(warmup)fs.writeFileSync(target,'GDPC warmup');else for(const name of ['index.html','index.js','index.wasm','index.pck','index.audio.worklet.js','index.icon.png','index.apple-touch-icon.png','index.png'])fs.writeFileSync(path.join(path.dirname(target),name),name.endsWith('.html')?'<html><head></head><body><canvas></canvas></body></html>':'fixture');\nif(warmup || !${JSON.stringify(warmupOnly)})process.stderr.write(${JSON.stringify(diagnostic)});\nprocess.exit(0);\n`, { mode: 0o755 });
  const result = spawnSync(process.execPath, [path.join(repo, '.funnygames/build.mjs')], {
    cwd: repo,
    env: { ...process.env, GODOT_BIN: engine, GAME_RELEASE_ID: undefined, GAME_BASE_PATH: undefined },
    encoding: 'utf8',
  });
  return { result, repo, phases: await readFile(path.join(directory, 'phases.txt'), 'utf8') };
}

for (const diagnostic of [
  '\u001b[1;35mSCRIPT ERROR:\u001b[0;95m Parse Error: Unexpected token: Identifier:invalid\n   at: GDScript::reload (res://broken.gd:1)\u001b[0m\n',
  '\u001b[1;31mERROR:\u001b[0;91m Failed to load script res://broken.gd\u001b[0m\n',
  'ParseError: invalid script resource\n',
]) test(`rejects zero-exit final export diagnostics: ${diagnostic.replace(/\x1b\[[0-9;]*m/g, '').split(':')[0]}`, async t => {
  const { result, repo, phases } = await diagnosticFixture(t, diagnostic);
  assert.notEqual(result.status, 0, 'accepted script errors because Godot exited zero and emitted expected runtime files');
  assert.match(result.stderr, /Godot final export.*diagnostic/s);
  assert.doesNotMatch(result.stderr, /\x1b\[/, 'reported diagnostics must be readable without ANSI control codes');
  assert.equal(phases, 'warmup\nfinal\n', 'an unpublished import warmup must not accept a broken final export');
  assert.equal(await access(new URL(`file://${repo}/dist`)).then(() => true, () => false), false, 'failed export exposed partial dist output');
});

test('cold import diagnostics are confined to an unpublished warmup before a clean final export', async t => {
  const diagnostic = '\u001b[1;31mERROR:\u001b[0;91m Unable to open res://.import/cold-texture.stex\u001b[0m\n';
  const { result, repo, phases } = await diagnosticFixture(t, diagnostic, true);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(phases, 'warmup\nfinal\n');
  assert.equal(await access(new URL(`file://${repo}/dist/index.html`)).then(() => true, () => false), true);
  assert.equal(await access(new URL(`file://${repo}/dist/import-warmup.pck`)).then(() => true, () => false), false);
});

test('allows known linux_headless RasterizerDummy diagnostics while still rejecting real errors', async t => {
  const benign =
    'ERROR: VisualServer attempted to free a NULL RID.\n' +
    'ERROR: Expected Image data size of 96x96x4 (without mipmaps) = 36864 bytes, got 49144 bytes instead.\n';
  const passRun = await diagnosticFixture(t, benign);
  assert.equal(passRun.result.status, 0, passRun.result.stderr);
  assert.equal(await access(new URL(`file://${passRun.repo}/dist/index.html`)).then(() => true, () => false), true);

  const mixed = `${benign}SCRIPT ERROR: Parse Error: Unexpected token\n`;
  const failRun = await diagnosticFixture(t, mixed);
  assert.notEqual(failRun.result.status, 0);
  assert.match(failRun.result.stderr, /SCRIPT ERROR/);
  assert.equal(await access(new URL(`file://${failRun.repo}/dist`)).then(() => true, () => false), false);
});
