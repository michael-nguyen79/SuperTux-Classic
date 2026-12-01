import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { installWebGLDiagnostics } from './webgl-diagnostics.mjs';

function fixture({ enabled = true, available = true, setupCanvas } = {}) {
  const elements = [];
  class Element extends EventTarget {
    constructor() { super(); this.style = {}; this.children = []; this.id = ''; }
    append(...children) { this.children.push(...children); }
    focus() {}
    select() {}
  }
  let gl;
  class Canvas extends Element {
    get width() { return this._width ?? 300; }
    set width(value) { this._width = value; }
    get height() { return this._height ?? 150; }
    set height(value) { this._height = value; }
    getContext(type, options) { this.received = [type, options]; return available ? gl : null; }
  }
  const canvas = new Canvas(); canvas.id = 'canvas';
  setupCanvas?.(canvas, Canvas);
  const nativeResult = {};
  gl = {
    canvas, lost: false,
    isContextLost() { return this.lost; },
    getContextAttributes() { return this.lost ? null : { antialias: false }; },
    getSupportedExtensions() { return []; },
    beginTransformFeedback() { return nativeResult; },
    bindFramebuffer() { return nativeResult; },
    texImage2D() {},
    texStorage2D() {},
    compileShader() {},
  };
  const window = new EventTarget();
  Object.assign(window, {
    window,
    location: { search: enabled ? '?diagnostics=1' : '', pathname: '/releases/test/index.html' },
    navigator: { userAgent: 'fixture', clipboard: { writeText: async () => {} } },
    innerWidth: 430, innerHeight: 742, devicePixelRatio: 3,
    HTMLCanvasElement: Canvas, URLSearchParams,
    performance: { now: () => 10 },
    document: {
      body: { append: element => elements.push(element) },
      addEventListener: new EventTarget().addEventListener.bind(new EventTarget()),
      getElementById: id => id === 'canvas' ? canvas : null,
      createElement: () => new Element(),
    },
    console: { error() {} },
    setTimeout() {},
  });
  window.addEventListener = window.addEventListener.bind(window);
  runInNewContext(`(${installWebGLDiagnostics.toString()})()`, window);
  const lossEvent = (target = canvas, type = 'webglcontextlost', statusMessage = '') => {
    const event = new Event(type);
    Object.defineProperty(event, 'statusMessage', { value: statusMessage });
    target.dispatchEvent(event);
  };
  const snapshot = () => {
    elements[0].children[1].onclick();
    return JSON.parse(elements[0].children[2].value);
  };
  return { canvas, gl, window, lossEvent, snapshot, nativeResult, elements };
}

test('normal launch installs no observer or WebGL wrapper', () => {
  const f = fixture({ enabled: false });
  assert.equal(f.elements.length, 0);
  assert.equal(f.window.__webglDiagnostics, undefined);
  assert.equal(f.canvas.getContext('webgl2'), f.gl);
  assert.equal(Object.hasOwn(f.gl, 'calls'), false);
});

test('context loss evidence survives later rendering calls and preserves the first loss snapshot', () => {
  const f = fixture();
  const options = { antialias: false };
  assert.equal(f.canvas.getContext('webgl2', options), f.gl);
  assert.equal(f.canvas.received[1], options);
  assert.equal(f.gl.beginTransformFeedback(0), f.nativeResult);
  f.gl.lost = true;
  f.lossEvent();
  for (let i = 0; i < 50; i++) f.gl.beginTransformFeedback(0);
  const report = f.snapshot();
  assert.ok(report.events.some(event => event.event === 'webglcontextlost'), 'hot GL calls evicted the failure event');
  assert.equal(report.contextLosses[0].calls.beginTransformFeedback, 1, 'calls after failure changed the first-loss evidence');
  assert.equal(report.contextLosses.length, 1);
  assert.equal(report.contexts.find(c => c.target === 'canvas').lost, true);
});

test('a failed context creation still captures the browser status message', () => {
  const f = fixture({ available: false });
  assert.equal(f.canvas.getContext('webgl2'), null);
  f.lossEvent(f.canvas, 'webglcontextcreationerror', 'GPU process unavailable');
  const report = f.snapshot();
  assert.ok(report.events.some(event => event.event === 'webglcontextcreationerror' && event.detail === 'GPU process unavailable'));
  assert.equal(report.contexts[0].created, false);
});

test('canvas resizes and page transitions remain in the failure evidence', () => {
  const f = fixture();
  f.canvas.getContext('webgl2');
  f.canvas.width = 430; f.canvas.height = 742;
  f.window.dispatchEvent(new Event('pagehide'));
  f.gl.lost = true; f.lossEvent();
  const report = f.snapshot();
  assert.ok(report.events.some(e => e.event === 'canvas.width' && e.detail.to[0] === 430));
  assert.ok(report.events.some(e => e.event === 'canvas.height' && e.detail.to[1] === 742));
  assert.ok(report.events.some(e => e.event === 'pagehide'));
  assert.deepEqual(report.contextLosses[0].canvas, [430, 742]);
});

test('texture records retain format and null-data allocations without claiming resident VRAM', () => {
  const f = fixture(); f.canvas.getContext('webgl2');
  f.gl.texImage2D(3553, 0, 6406, 4096, 4096, 0, 6406, 5121, null);
  const report = f.snapshot();
  assert.ok(Array.isArray(report.contexts[0].largestTextureRequests), 'missing texture format evidence');
  const request = report.contexts[0].largestTextureRequests[0];
  assert.deepEqual(request.size, [4096, 4096]);
  assert.equal(request.format, 6406); assert.equal(request.type, 5121);
  assert.equal(request.hasSource, false);
  assert.equal(report.version, 2);
  assert.equal(report.contexts[0].textureUploadBytes, undefined);
});

test('a later browser loss event enriches the first snapshot after its history was evicted', () => {
  const f = fixture(); f.canvas.getContext('webgl2');
  f.gl.lost = true; f.gl.beginTransformFeedback(0);
  f.lossEvent(f.canvas, 'webglcontextlost', 'GPU process unavailable');
  for (let i = 0; i < 40; i++) f.gl.compileShader({});
  const report = f.snapshot();
  assert.equal(report.contextLosses[0].contextLostEvent?.statusMessage, 'GPU process unavailable');
  assert.equal(report.contextLosses[0].calls.beginTransformFeedback, 1);
  assert.equal(report.contextLosses[0].calls.compileShader, undefined);
});

test('failed anonymous availability probes preserve the browser creation status', () => {
  const f = fixture({ available: false });
  const probe = new f.window.HTMLCanvasElement();
  assert.equal(probe.getContext('webgl2'), null);
  f.lossEvent(probe, 'webglcontextcreationerror', 'WebGL unavailable');
  const report = f.snapshot();
  assert.equal(report.contexts[0].target, 'availability-probe');
  assert.ok(report.events.some(e => e.event === 'webglcontextcreationerror' && e.detail === 'WebGL unavailable'));
});

test('an existing canvas accessor keeps its native setter behavior', () => {
  let calls = 0;
  const f = fixture({ setupCanvas(canvas, Canvas) {
    const descriptor = Object.getOwnPropertyDescriptor(Canvas.prototype, 'width');
    Object.defineProperty(canvas, 'width', { configurable: true,
      get() { return descriptor.get.call(this); },
      set(value) { calls++; descriptor.set.call(this, value); },
    });
  } });
  f.canvas.width = 430;
  assert.equal(calls, 1); assert.equal(f.canvas.width, 430);
});
