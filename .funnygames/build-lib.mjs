import { installWebGLDiagnostics } from './webgl-diagnostics.mjs';

export function releaseContext(env) {
  const releaseId = env.GAME_RELEASE_ID;
  const basePath = env.GAME_BASE_PATH;
  if (releaseId === undefined && basePath === undefined)
    return { releaseId: null, basePath: "./" };
  if (
    !releaseId ||
    !/^[a-f0-9]{40}-[1-9][0-9]*-[1-9][0-9]*$/.test(releaseId) ||
    basePath !== `/releases/${releaseId}/`
  ) {
    throw new Error(
      "Set GAME_RELEASE_ID to <sha40>-<runid>-<attempt> and GAME_BASE_PATH to /releases/<same-id>/ together",
    );
  }
  return { releaseId, basePath };
}

export function prepareProject(source) {
  const marker = "[rendering]";
  const start = source.indexOf(marker);
  if (start < 0) throw new Error("Missing rendering settings");
  const remaining = source.slice(start + marker.length);
  const next = remaining.search(/\r?\n\[/);
  const body = next < 0 ? remaining : remaining.slice(0, next);
  const rest = next < 0 ? "" : remaining.slice(next);
  // This is a 2D game. Default GLES3 shadows, reflection atlases and the
  // unused ProceduralSky otherwise reserve large 3D textures on web/mobile.
  // Keep sampling enabled for the game's SCREEN_TEXTURE effects.
  const settings = {
    "quality/driver/driver_name": '"GLES3"',
    "quality/intended_usage/framebuffer_allocation": "0",
    "quality/depth/hdr": "false",
    "quality/directional_shadow/size": "128",
    "quality/shadow_atlas/size": "128",
    "quality/shadow_atlas/cubemap_size": "128",
    "quality/reflections/atlas_size": "128",
    "environment/default_environment": '""',
    "vram_compression/import_etc": "true",
    "vram_compression/import_etc2": "true",
    "vram_compression/import_s3tc": "true",
  };
  const kept = body.split(/\r?\n/).filter(line => {
    const key = line.split("=", 1)[0].trim().split(".", 1)[0];
    return !Object.hasOwn(settings, key);
  }).join("\n").trim();
  return source.slice(0, start) + marker + "\n\n" +
    Object.entries(settings).map(([key, value]) => `${key}=${value}`).join("\n") +
    "\n" + kept + "\n" + rest;
}

// A dedicated temporary profile preserves every checked-in native/web profile.
export const webPreset = `[preset.0]
name="FunnyGames R2 Web"
platform="HTML5"
runnable=true
custom_features=""
export_filter="all_resources"
include_filter="*.json,*.txt,*.csv,*.cfg,*.md"
exclude_filter=".funnygames/*,dist/*,export/*,Exports/*,linux/*,android/*,addons/*"
export_path=""
script_export_mode=1
script_encryption_key=""

[preset.0.options]
custom_template/debug=""
custom_template/release=""
variant/export_type=0
vram_texture_compression/for_desktop=true
vram_texture_compression/for_mobile=true
html/export_icon=true
html/custom_html_shell=""
html/head_include=""
html/canvas_resize_policy=2
html/focus_canvas_on_start=true
html/experimental_virtual_keyboard=false
progressive_web_app/enabled=false
`;

export function adaptHtml(html, { basePath }) {
  if (!html.includes("<head>") || !html.includes("</body>") || !html.includes("</canvas>"))
    throw new Error("Unexpected Godot HTML shell");
  return html.replace("<head>", `<head>\n<base href="${basePath}">`).replace(
    '</canvas>',
    `</canvas>\n<script>(${installWebGLDiagnostics.toString()})();</script>`,
  );
}

// The title overrides WorldButton's script with null, leaving its two inherited
// signals aimed at missing methods. A plain themed Button keeps title behavior.
export function prepareTitleScene(source) {
  return source
    .replace(
      "[gd_scene load_steps=12 format=2]",
      "[gd_scene load_steps=11 format=2]",
    )
    .replace(
      '[ext_resource path="res://scenes/menus/WorldButton.tscn" type="PackedScene" id=9]\n',
      "",
    )
    .replace(
      '[node name="StartGame" parent="TitleContent/Menu/VBoxContainer" instance=ExtResource( 9 )]',
      '[node name="StartGame" type="Button" parent="TitleContent/Menu/VBoxContainer"]\nmargin_right = 350.0',
    );
}
