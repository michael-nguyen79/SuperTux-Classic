// Opt-in, local diagnosis only. Never reads/writes saves or changes GL settings.
export function installWebGLDiagnostics() {
  if (!new URLSearchParams(location.search).has('diagnostics')) return;
  const report = {
    version: 2, release: location.pathname, userAgent: navigator.userAgent,
    viewport: [innerWidth, innerHeight, devicePixelRatio],
    contexts: [], contextLosses: [], events: [], errors: [],
  };
  const live = [];
  const seen = new WeakSet();
  const observedCanvases = new WeakSet();
  const capturedLosses = new WeakMap();
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const record = (event, detail) => {
    report.events.push({ ms: elapsed(), event, detail });
    if (report.events.length > 32) report.events.shift();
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
  // observedAfter identifies detection, not the cause of asynchronous GPU loss.
  const observeLoss = (gl, state, observedAfter, statusMessage = '') => {
    const previous = capturedLosses.get(gl);
    if (previous) {
      if (observedAfter === 'webglcontextlost' && !previous.contextLostEvent) {
        previous.contextLostEvent = { ms: elapsed(), statusMessage };
      }
      return;
    }
    if (!gl.isContextLost()) return;
    const evidence = JSON.parse(JSON.stringify(state));
    evidence.canvas = [gl.canvas.width, gl.canvas.height];
    const loss = {
      ms: elapsed(), observedAfter, statusMessage,
      ...evidence, lost: true, recentEvents: report.events.slice(),
    };
    if (observedAfter === 'webglcontextlost') loss.contextLostEvent = { ms: elapsed(), statusMessage };
    capturedLosses.set(gl, loss);
    report.contextLosses.push(loss);
    if (report.contextLosses.length > 4) report.contextLosses.shift();
    panel.open = true;
    snapshot();
  };
  copy.onclick = async () => {
    snapshot();
    try { await navigator.clipboard.writeText(output.value); copy.textContent = 'Copied'; }
    catch { output.focus(); output.select(); copy.textContent = 'Select and copy report below'; }
  };
  const observeCanvas = canvas => {
    if (observedCanvases.has(canvas)) return;
    observedCanvases.add(canvas);
    for (const event of ['webglcontextlost', 'webglcontextrestored', 'webglcontextcreationerror']) {
      canvas.addEventListener(event, e => {
        record(event, e.statusMessage || '');
        const context = live.find(item => item.gl.canvas === canvas);
        if (context) observeLoss(context.gl, context.state, event, e.statusMessage || '');
        panel.open = true; snapshot();
      });
    }
    if (canvas.id !== 'canvas') return;
    for (const dimension of ['width', 'height']) {
      const ownDescriptor = Object.getOwnPropertyDescriptor(canvas, dimension);
      if (ownDescriptor && !ownDescriptor.configurable) continue;
      const descriptor = ownDescriptor ?? Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, dimension);
      if (!descriptor?.get || !descriptor?.set) continue;
      Object.defineProperty(canvas, dimension, {
        configurable: true, enumerable: descriptor.enumerable,
        get() { return descriptor.get.call(this); },
        set(value) {
          const from = [this.width, this.height];
          descriptor.set.call(this, value);
          record(`canvas.${dimension}`, { from, to: [this.width, this.height] });
          const context = live.find(item => item.gl.canvas === canvas);
          if (context) observeLoss(context.gl, context.state, `canvas.${dimension}`);
        },
      });
    }
  };
  const gameCanvas = document.getElementById('canvas');
  if (gameCanvas) observeCanvas(gameCanvas);
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type) {
    if (/^(webgl2?|experimental-webgl)$/.test(type)) observeCanvas(this);
    const gl = original.apply(this, arguments);
    if (!/^(webgl2?|experimental-webgl)$/.test(type) || (gl && seen.has(gl))) return gl;
    const state = {type, target: this.id || 'availability-probe', created: !!gl,
      lost: gl?.isContextLost(), canvas: [this.width, this.height]};
    state.attributes = gl?.getContextAttributes();
    state.firstVertexSupported = gl?.getSupportedExtensions()?.includes('WEBGL_provoking_vertex');
    report.contexts.push(state);
    if (report.contexts.length > 16) report.contexts.shift();
    record('getContext', `${state.target} ${type} lost=${state.lost}`);
    if (!gl) { snapshot(); return gl; }
    seen.add(gl);
    if (this.id !== 'canvas') return gl;
    state.calls = {};
    // These are cumulative call estimates, NOT live/resident GPU memory.
    state.texImageRgba8EquivalentBytes = 0;
    state.bufferDataRequestedBytes = 0;
    state.largestTextureRequests = [];
    live.push({gl, state});
    observeLoss(gl, state, 'getContext');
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
        } else if ((name === 'texImage2D' && args.length >= 9) || name === 'texStorage2D' || name === 'compressedTexImage2D') {
          const width = args[3], height = args[4];
          const request = { method: name, size: [width, height], internalFormat: args[2] };
          if (name === 'texImage2D') {
            state.texImageRgba8EquivalentBytes += width * height * 4;
            request.format = args[6]; request.type = args[7]; request.hasSource = args[8] != null;
          }
          state.largestTextureRequests.push(request);
          state.largestTextureRequests.sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1]);
          state.largestTextureRequests.length = Math.min(state.largestTextureRequests.length, 8);
        } else if (name === 'bufferData') {
          const source = args[1];
          const bytes = source?.BYTES_PER_ELEMENT || 1;
          state.bufferDataRequestedBytes += typeof source === 'number' ? source :
            args.length >= 5 && args[4] > 0 ? args[4] * bytes :
            Math.max(0, (source?.byteLength || 0) - (args[3] || 0) * bytes);
        }
        // Per-frame transform-feedback calls stay in counters, never evict events.
        if (['compileShader','linkProgram','renderbufferStorage','renderbufferStorageMultisample'].includes(name)) record(name, args.filter(v => typeof v === 'number'));
        try {
          const result = native.apply(this, args);
          observeLoss(gl, state, name);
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
  for (const event of ['resize', 'pagehide', 'pageshow', 'visibilitychange']) {
    const target = event === 'visibilitychange' ? document : window;
    target.addEventListener(event, e => record(event, {
      viewport: [innerWidth, innerHeight, devicePixelRatio],
      visibility: document.visibilityState, persisted: e.persisted,
    }));
  }
  const error = console.error;
  console.error = function (...args) { failure(args.join(' ')); return error.apply(this, args); };
  for (const delay of [1000, 3000, 6000, 12000, 25000]) setTimeout(snapshot, delay);
  snapshot();
}
