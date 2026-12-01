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
  let project = source;

  project = project.replace(/quality\/driver\/driver_name=.*\n/g, "");
  if (!project.includes("[rendering]"))
    throw new Error("Missing rendering settings");
  return project.replace(
    "[rendering]",
    '[rendering]\n\nquality/driver/driver_name="GLES3"\nvram_compression/import_etc=true\nvram_compression/import_etc2=true\nvram_compression/import_s3tc=true',
  );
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

// Godot's canvas shader has a flat modulate_interp with the same value at
// every vertex of a primitive. Prefer the GPU's native first-vertex convention
// when available, avoiding WebKit/ANGLE's last-vertex emulation on Apple GPUs.
// Scope the hook to the game's canvas; availability probes stay untouched.
function configureWebGLCanvas(canvas) {
  if (!canvas) return;
  const getContext = canvas.getContext;
  const configured = new WeakSet();
  canvas.getContext = function (type) {
    const gl = getContext.apply(this, arguments);
    if (type === "webgl2" && gl && !configured.has(gl)) {
      const ext = gl.getExtension("WEBGL_provoking_vertex");
      if (ext) ext.provokingVertexWEBGL(ext.FIRST_VERTEX_CONVENTION_WEBGL);
      configured.add(gl);
    }
    return gl;
  };
}

export function adaptHtml(html, { basePath }) {
  if (
    !html.includes("<head>") ||
    !html.includes("</body>") ||
    !html.includes("</canvas>")
  )
    throw new Error("Unexpected Godot HTML shell");
  return html
    .replace("<head>", `<head>\n<base href="${basePath}">`)
    .replace(
      "</canvas>",
      `</canvas>\n<script>(${configureWebGLCanvas.toString()})(document.getElementById('canvas'));</script>`,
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
