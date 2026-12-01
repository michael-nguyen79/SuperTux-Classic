import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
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
    assert.match(html, /href="licenses.html"/);
    assert.doesNotMatch(html, /persistentPaths|serviceWorker|https?:/);
  });
}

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
