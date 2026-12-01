# FunnyGames R2 web adapter

Run with Node 24+ and the official Godot 3.6.2 stable editor plus matching regular HTML5 templates installed:

```sh
node --test .funnygames/build.test.mjs
GODOT_BIN=/absolute/path/to/godot node .funnygames/build.mjs
```

For an immutable release, pass both `GAME_RELEASE_ID=<checked-out-sha40>-<runid>-<attempt>` and `GAME_BASE_PATH=/releases/<same-id>/`. The adapter rejects partial, malformed, mismatched, or wrong-source pairs. With neither variable, it builds a relative local preview. `dist/index.html` is the entry point; upload the entire `dist/` tree, including `.pck`, `.wasm`, `.js`, the audio worklet, icons, and notices. The generated base element keeps every runtime asset within its release prefix. No external API, CDN, or account is needed.

The adapter copies source to an OS temporary directory, imports and exports there with `--no-window --audio-driver Dummy --export "FunnyGames R2 Web"`, and removes the temporary copy. It never rewrites the checked-in project or export profiles. The web profile is regular single-thread HTML5 (`variant/export_type=0`), GLES3/WebGL 2, with desktop/mobile texture imports and PWA disabled. It needs no cross-origin isolation headers. Original license notices and source information remain in `licenses.html` and `licenses/`, without an overlay on the playfield. `licenses/SOURCE.txt` points to the exact checkout commit and complete public source archive, including this build adapter.

The project lives in `SourceCode/`. The temporary title scene uses a plain Button so inherited WorldButton signals do not call missing methods after the title nulls its script. The web project keeps the original GLES3/WebGL 2 renderer; checked-in native profiles are untouched. The GPL license, project/assets README, original in-game credits, privacy notice, and exact corresponding source revision/archive links ship with every build.

GLES2 was tested and rejected for this project because Godot 3.6.2 reported stale custom shader IDs during worldmap-to-level transitions. Keeping the original GLES3 renderer passed real movement/jump checks without engine errors. This release requires WebGL 2.

The web-only project uses 2D framebuffer allocation with sampling, SDR and small unused 3D shadow/reflection atlases, and does not load the default ProceduralSky. This avoids allocating desktop-sized 3D textures for the 2D game while retaining `SCREEN_TEXTURE` shaders, GLES3 and GPU particles. Save identity and checked-in native settings are unchanged. A desktop WebKit allocation probe through first-level gameplay estimated a peak of 266 MiB before and 79 MiB after (explicit GL resources only; excludes driver/shader memory). Qualify on the affected iPhone before portal promotion.

Temporary iPhone diagnosis: append `?diagnostics=1` to a candidate release URL to observe actual WebGL creation, shader work, texture/buffer uploads and context loss. Use **Copy WebGL report** to copy the local report. It does not read/write saves, change GL attributes, or send telemetry. Normal URLs do not install the observer. The first-vertex mitigation trial did not resolve the affected iPhone and has been removed. Do not promote a candidate until the device can play, reopen the game and then launch another WebGL game without context loss.

## Save compatibility

Save schema remains version 1. Project name, custom user directory (`SuperTuxClassic`), and original save filenames remain unchanged: `savefiles/`, `options/options.dat`, and `options/ctrl.json`. Godot HTML5 persists `user://` in the origin-scoped IndexedDB database/mount `/userfs`; release URL prefixes do not enter the database name. The bucket-per-game origin is therefore significant: publishing a new release path on the same game origin preserves saves. Changing origin, clearing site data, or blocking IndexedDB creates a separate/temporary save context. No migration or renaming is performed.

## Export provenance

Official Godot 3.6.2 stable release: `godotengine/godot-builds`, commit `3cd3caab6`.

- macOS editor archive SHA256: `1430f3fae6240795a0bc8c52043f0ed712ecf5867d0fddc9e3a2abcd37bea8db`
- Export templates TPZ SHA256: `41bdd00ac3141fc50f8eb261d4cf6f25c46dba6abb2401dfe49b39cba555898e`
- Extracted `webassembly_release.zip` SHA256: `002c5b09f1d13c06e4e7b9fd33c4532920b549dd03c0538f7b8145b62ef31761`
- Extracted `webassembly_debug.zip` SHA256: `8704dd3c061e597aa4f9225a6f83795de566c95ab45464abe73bd2bbc970e4c9`

Install the two regular templates under Godot's `templates/3.6.2.stable/` directory. Self-contained installations use `._sc_` next to the editor binary and `editor_data/templates/3.6.2.stable/`. Godot notices in `licenses/` are copied from this engine revision.

## Browser verification

Serve `dist/` over HTTP at a nested `/releases/<id>/` prefix with `.wasm` as `application/wasm` and `.pck` as `application/octet-stream`. Use a 1280×720 viewport and a fresh browser profile. Check all requests stay on the game origin/prefix, there are no script/engine errors, and no service worker is registered. Godot 3.6.2 emits a browser ScriptProcessorNode deprecation warning; headless Chromium may report GPU ReadPixels performance warnings.

With a fresh profile, press Enter, wait 300 ms, Enter, wait 500 ms, Escape, then wait 900 ms to reach the worldmap. Press Down, wait 350 ms, Enter, then wait about 5.7 seconds for the first level introduction to expire. Hold Right and Space for 500 ms: Tux jumps onto the first question blocks (roughly x=110,y=430 to x=378,y=300). Escape opens the centered PAUSED/Continue menu; Enter resumes. This checks actual player input in addition to startup. The original options file was verified across different release URL prefixes. Game progress files are written when levels are completed; the upstream pause button labelled Save and Quit only returns to the title.

Diagnostic report version 2 preserves a separate first-loss snapshot in `contextLosses`, so subsequent render calls cannot overwrite the evidence. `observedAfter` is the call after which loss was detected, not proof that it caused an asynchronous GPU failure. Canvas width/height changes, page lifecycle events, and texture allocation formats are recorded. `texImageRgba8EquivalentBytes` and `bufferDataRequestedBytes` are cumulative call estimates, not measurements of resident VRAM. The observer never calls `getError`, changes context attributes, or attempts automatic recovery.
