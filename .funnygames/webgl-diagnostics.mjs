// Temporary, opt-in diagnosis. No storage reads/writes, network requests, or
// rendering settings are changed. Remove after affected-device qualification.
export function installWebGLDiagnostics() {
  if (!new URLSearchParams(location.search).has('diagnostics')) return;
  const report = {
    version: 1, release: location.pathname, userAgent: navigator.userAgent,
    viewport: [innerWidth, innerHeight, devicePixelRatio], contexts: [], events: [], errors: [],
  };
  const live = [];
  const seen = new WeakSet();
  const started = performance.now();
  const record = (event, detail) => {
    report.events.push({ ms: Math.round(performance.now() - started), event, detail });
    if (report.events.length > 16) report.events.shift();
  };
  const panel = document.createElement('details');
  panel.style.cssText = 'position:fixed;bottom:0;left:0;right:0;max-height:55vh;overflow:auto;z-index:2147483647;background:#fff;color:#111;padding:8px;font:12px/1.3 monospace;text-align:left;touch-action:auto';
  const title = document.createElement('summary');
  title.textContent = 'WebGL diagnostics — tap to open';
  const copy = document.createElement('button');
  copy.textContent = 'Copy WebGL report';
  copy.style.cssText = 'padding:10px;margin:6px;background:#222;color:white;font:14px system-ui';
  const output = document.createElement('textarea');
  output.readOnly = true;
  output.style.cssText = 'display:block;width:100%;height:28vh;font:11px monospace;color:#111;background:#fff';
  panel.append(title, copy, output);
  document.body.append(panel);
  const snapshot = () => {
    for (const {gl, state} of live) {
      state.lost = gl.isContextLost();
      state.canvas = [gl.canvas.width, gl.canvas.height];
    }
    output.value = JSON.stringify(report, null, 2);
    window.__webglDiagnostics = report;
  };
  copy.onclick = async () => {
    snapshot();
    try { await navigator.clipboard.writeText(output.value); copy.textContent = 'Copied'; }
    catch { output.focus(); output.select(); copy.textContent = 'Select and copy report below'; }
  };
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type) {
    const gl = original.apply(this, arguments);
    if (!/^(webgl2?|experimental-webgl)$/.test(type)) return gl;
    const state = {type, target: this.id || 'availability-probe', created: !!gl,
      lost: gl?.isContextLost(), canvas: [this.width, this.height]};
    if (!gl || !seen.has(gl)) {
      state.attributes = gl?.getContextAttributes();
      state.firstVertexSupported = gl?.getSupportedExtensions()?.includes('WEBGL_provoking_vertex');
      report.contexts.push(state);
      record('getContext', `${state.target} ${type} lost=${state.lost}`);
    }
    if (!gl || seen.has(gl) || this.id !== 'canvas') return gl;
    seen.add(gl);
    state.calls = {}; state.textureUploadBytes = 0; state.bufferUploadBytes = 0;
    live.push({gl, state});
    for (const event of ['webglcontextlost', 'webglcontextrestored', 'webglcontextcreationerror']) {
      this.addEventListener(event, e => { record(event, e.statusMessage || ''); panel.open = true; snapshot(); });
    }
    const methods = ['getContextAttributes','createFramebuffer','bindFramebuffer','compileShader','linkProgram','shaderSource','getShaderInfoLog','getProgramInfoLog',
      'texImage2D','compressedTexImage2D','texStorage2D','renderbufferStorage','renderbufferStorageMultisample',
      'bufferData','createTexture','deleteTexture','createBuffer','deleteBuffer','beginTransformFeedback',
      'drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced'];
    for (const name of methods) {
      const native = gl[name];
      if (typeof native !== 'function') continue;
      gl[name] = function (...args) {
        state.calls[name] = (state.calls[name] || 0) + 1;
        state.lastCall = name;
        if (name === 'shaderSource') {
          const flats = String(args[1]).split('\n').filter(line => /\bflat\b/.test(line));
          if (flats.length) state.flatDeclarations = [...new Set([...(state.flatDeclarations || []), ...flats])].slice(0, 8);
        } else if (name === 'texImage2D' && args.length >= 9) {
          const [width, height] = [args[3], args[4]];
          state.textureUploadBytes += width * height * 4;
          if (!state.largestTexture || width * height > state.largestTexture[0] * state.largestTexture[1]) state.largestTexture = [width, height];
        } else if (name === 'bufferData') {
          const source = args[1];
          const bytes = source?.BYTES_PER_ELEMENT || 1;
          state.bufferUploadBytes += typeof source === 'number' ? source :
            args.length >= 5 && args[4] > 0 ? args[4] * bytes :
            Math.max(0, (source?.byteLength || 0) - (args[3] || 0) * bytes);
        }
        if (['compileShader','linkProgram','beginTransformFeedback','renderbufferStorage','renderbufferStorageMultisample'].includes(name)) record(name, args.filter(v => typeof v === 'number'));
        try {
          const result = native.apply(this, args);
          if (name === 'getContextAttributes' && result === null) { record(name, 'returned null'); snapshot(); }
          if ((name === 'getShaderInfoLog' || name === 'getProgramInfoLog') && result) record(name, String(result).slice(0, 300));
          return result;
        } catch (error) { record('exception', `${name}: ${error.message}`); snapshot(); throw error; }
      };
    }
    snapshot();
    return gl;
  };
  const failure = value => {
    report.errors.push(String(value).slice(0, 350));
    report.errors = report.errors.slice(-6);
    panel.open = true; snapshot();
  };
  addEventListener('error', e => failure(e.message));
  addEventListener('unhandledrejection', e => failure(e.reason?.message || e.reason));
  const error = console.error;
  console.error = function (...args) { failure(args.join(' ')); return error.apply(this, args); };
  for (const delay of [1000, 3000, 6000, 12000, 25000]) setTimeout(snapshot, delay);
  snapshot();
}
