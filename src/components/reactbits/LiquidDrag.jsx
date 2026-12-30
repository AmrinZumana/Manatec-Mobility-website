import { useEffect, useRef, useState } from 'react';

const VERTEX_SHADER = `
  attribute vec2 aPosition;
  varying vec2 vUv;
  void main() {
    vUv = aPosition * 0.5 + 0.5;
    vUv.y = 1.0 - vUv.y;
    gl_Position = vec4(aPosition, 0.0, 1.0);
  }
`;

// Image-only liquid distortion transition preserving alpha transparency & aspect-contain framing
const FRAGMENT_SHADER = `
  precision mediump float;

  varying vec2 vUv;
  uniform sampler2D uCurr;
  uniform sampler2D uNext;
  uniform vec2 uResolution;
  uniform vec2 uCurrSize;
  uniform vec2 uNextSize;
  uniform float uProgress;
  uniform float uTime;
  uniform float uDistortion;
  uniform float uDispersion;
  uniform float uShine;
  uniform float uIsDark;

  vec2 containUv(vec2 uv, vec2 canvasSize, vec2 texSize) {
    float canvasAspect = canvasSize.x / max(canvasSize.y, 1.0);
    float texAspect = texSize.x / max(texSize.y, 1.0);
    vec2 scale = vec2(1.0);
    if (canvasAspect > texAspect) {
      scale.x = texAspect / canvasAspect;
    } else {
      scale.y = canvasAspect / texAspect;
    }
    vec2 centered = (uv - 0.5) / scale + 0.5;
    return centered;
  }

  vec4 sampleContain(sampler2D tex, vec2 uv, vec2 texSize) {
    vec2 cuv = containUv(uv, uResolution, texSize);
    if (cuv.x < 0.0 || cuv.x > 1.0 || cuv.y < 0.0 || cuv.y > 1.0) {
      return vec4(0.0);
    }
    return texture2D(tex, cuv);
  }

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    // Smooth eased progress envelope: 0 at rest, peaks at mid-transition
    float waveEnv = sin(p * 3.14159265);

    // Organic liquid flow field
    float n1 = noise(vUv * 4.2 + vec2(uTime * 0.35, -uTime * 0.18));
    float n2 = noise(vUv * 7.8 - vec2(uTime * 0.25, uTime * 0.22));
    float liquid = (n1 * 0.65 + n2 * 0.35 - 0.5) * 2.0;

    // Horizontal directional swipe with liquid wave edge
    float edgePos = mix(-0.18, 1.18, p);
    float mask = smoothstep(edgePos - 0.22, edgePos + 0.22, vUv.x + liquid * 0.12 * waveEnv);

    // Displacement vectors
    float dispAmt = uDistortion * waveEnv * 0.075;
    vec2 currOffset = vec2(-p * 0.08 + liquid * dispAmt, (n2 - 0.5) * dispAmt * 0.65);
    vec2 nextOffset = vec2((1.0 - p) * 0.08 + liquid * dispAmt, (n1 - 0.5) * dispAmt * 0.65);

    // Subtle chromatic dispersion along the transition front
    float chroma = uDispersion * waveEnv * 0.008;

    vec4 cBase = sampleContain(uCurr, vUv + currOffset, uCurrSize);
    float cR = sampleContain(uCurr, vUv + currOffset + vec2(chroma, 0.0), uCurrSize).r;
    float cB = sampleContain(uCurr, vUv + currOffset - vec2(chroma, 0.0), uCurrSize).b;
    vec4 currCol = vec4(mix(cBase.r, cR, waveEnv), cBase.g, mix(cBase.b, cB, waveEnv), cBase.a);

    vec4 nBase = sampleContain(uNext, vUv + nextOffset, uNextSize);
    float nR = sampleContain(uNext, vUv + nextOffset + vec2(chroma, 0.0), uNextSize).r;
    float nB = sampleContain(uNext, vUv + nextOffset - vec2(chroma, 0.0), uNextSize).b;
    vec4 nextCol = vec4(mix(nBase.r, nR, waveEnv), nBase.g, mix(nBase.b, nB, waveEnv), nBase.a);

    vec4 color = mix(nextCol, currCol, mask);

    // Restrained cyan liquid edge sheen only where alpha is visible
    float edgeGlow = exp(-pow((vUv.x + liquid * 0.09 * waveEnv - edgePos) / 0.085, 2.0));
    vec3 sheenColor = uIsDark > 0.5 ? vec3(0.18, 0.85, 0.96) : vec3(0.03, 0.57, 0.72);
    color.rgb += sheenColor * edgeGlow * waveEnv * uShine * color.a;

    // Premultiply RGB by alpha for clean blending over the hero background & DotGrid
    color.rgb = clamp(color.rgb, 0.0, 1.0) * color.a;
    gl_FragColor = color;
  }
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export default function LiquidDrag({
  images = [],
  interval = 4000,
  transitionDuration = 1100,
  distortion = 1.0,
  dispersion = 0.7,
  shine = 0.35,
  isDark = true,
  className = '',
  ariaLabel = 'Vehicle gallery',
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const stateRef = useRef({
    gl: null,
    program: null,
    textures: [],
    sizes: [],
    loaded: [],
    currIdx: 0,
    nextIdx: 0,
    progress: 0,
    transitioning: false,
    transitionStart: 0,
    rafId: null,
    mounted: true,
    isDark,
    distortion,
    dispersion,
    shine,
  });

  // Sync theme / shader props without recreating WebGL context
  useEffect(() => {
    stateRef.current.isDark = isDark;
    stateRef.current.distortion = distortion;
    stateRef.current.dispersion = dispersion;
    stateRef.current.shine = shine;
  }, [isDark, distortion, dispersion, shine]);

  // Respect prefers-reduced-motion
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  // Preload all images in background to prevent blank frames
  useEffect(() => {
    let cancelled = false;
    images.forEach((item) => {
      if (!item?.src) return;
      loadImage(item.src).catch(() => {
        if (!cancelled) {
          // Silently ignore individual preload failures
        }
      });
    });
    return () => {
      cancelled = true;
    };
  }, [images]);

  // Initialize WebGL renderer
  useEffect(() => {
    const s = stateRef.current;
    s.mounted = true;

    if (!images.length) return undefined;
    if (reducedMotion || webglFailed) return undefined;

    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return undefined;

    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
    });
    if (!gl) {
      setWebglFailed(true);
      return undefined;
    }

    const program = createProgram(gl);
    if (!program) {
      setWebglFailed(true);
      return undefined;
    }

    s.gl = gl;
    s.program = program;
    gl.useProgram(program);

    // Fullscreen quad
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const posLoc = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const locs = {
      curr: gl.getUniformLocation(program, 'uCurr'),
      next: gl.getUniformLocation(program, 'uNext'),
      resolution: gl.getUniformLocation(program, 'uResolution'),
      currSize: gl.getUniformLocation(program, 'uCurrSize'),
      nextSize: gl.getUniformLocation(program, 'uNextSize'),
      progress: gl.getUniformLocation(program, 'uProgress'),
      time: gl.getUniformLocation(program, 'uTime'),
      distortion: gl.getUniformLocation(program, 'uDistortion'),
      dispersion: gl.getUniformLocation(program, 'uDispersion'),
      shine: gl.getUniformLocation(program, 'uShine'),
      isDark: gl.getUniformLocation(program, 'uIsDark'),
    };

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Placeholder 1x1 transparent texture
    const createEmptyTexture = () => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([0, 0, 0, 0])
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return tex;
    };

    s.textures = images.map(() => createEmptyTexture());
    s.sizes = images.map(() => [16, 9]);
    s.loaded = images.map(() => false);
    s.currIdx = 0;
    s.nextIdx = 0;
    s.progress = 0;
    s.transitioning = false;

    const uploadImage = (idx, img) => {
      if (!s.mounted || !s.gl) return;
      const tex = s.textures[idx];
      if (!tex) return;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      s.sizes[idx] = [img.naturalWidth || img.width || 16, img.naturalHeight || img.height || 9];
      s.loaded[idx] = true;
    };

    // Load all textures
    images.forEach((item, idx) => {
      loadImage(item.src)
        .then((img) => uploadImage(idx, img))
        .catch(() => {
          // Fallback to non-WebGL image if first image fails to upload
          if (idx === 0 && s.mounted) setWebglFailed(true);
        });
    });

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const handleContextLost = (e) => {
      e.preventDefault();
      if (s.mounted) setWebglFailed(true);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);

    const render = (now) => {
      if (!s.mounted) return;

      if (s.transitioning) {
        const elapsed = now - s.transitionStart;
        const raw = Math.min(1, elapsed / Math.max(300, transitionDuration));
        // Cubic ease in-out
        s.progress = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
        if (raw >= 1) {
          s.transitioning = false;
          s.currIdx = s.nextIdx;
          s.progress = 0;
        }
      }

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.textures[s.currIdx]);
      gl.uniform1i(locs.curr, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, s.textures[s.nextIdx]);
      gl.uniform1i(locs.next, 1);

      const cSize = s.sizes[s.currIdx] || [16, 9];
      const nSize = s.sizes[s.nextIdx] || [16, 9];

      gl.uniform2f(locs.resolution, canvas.width, canvas.height);
      gl.uniform2f(locs.currSize, cSize[0], cSize[1]);
      gl.uniform2f(locs.nextSize, nSize[0], nSize[1]);
      gl.uniform1f(locs.progress, s.progress);
      gl.uniform1f(locs.time, now * 0.001);
      gl.uniform1f(locs.distortion, s.distortion);
      gl.uniform1f(locs.dispersion, s.dispersion);
      gl.uniform1f(locs.shine, s.shine);
      gl.uniform1f(locs.isDark, s.isDark ? 1.0 : 0.0);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      s.rafId = requestAnimationFrame(render);
    };

    s.rafId = requestAnimationFrame(render);

    return () => {
      s.mounted = false;
      if (s.rafId != null) cancelAnimationFrame(s.rafId);
      ro.disconnect();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      s.textures.forEach((tex) => tex && gl.deleteTexture(tex));
      if (buffer) gl.deleteBuffer(buffer);
      if (program) gl.deleteProgram(program);
      s.gl = null;
      s.program = null;
      s.textures = [];
    };
  }, [images, reducedMotion, webglFailed, transitionDuration]);

  // Automatic advancing timer (pauses on hover/focus, disabled for reduced motion or single image)
  useEffect(() => {
    if (images.length <= 1 || isPaused || reducedMotion) return undefined;

    const timer = window.setInterval(() => {
      const s = stateRef.current;
      if (!s.mounted || s.transitioning) return;

      const next = (s.currIdx + 1) % images.length;
      setActiveIndex(next);

      if (!webglFailed && s.gl && s.loaded[next]) {
        s.nextIdx = next;
        s.progress = 0;
        s.transitioning = true;
        s.transitionStart = performance.now();
      } else {
        s.currIdx = next;
      }
    }, Math.max(1000, interval));

    return () => window.clearInterval(timer);
  }, [images.length, isPaused, reducedMotion, interval, webglFailed]);

  const currentItem = images[activeIndex] || images[0];

  if (!currentItem) return null;

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={ariaLabel}
      tabIndex={0}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
      className={`relative h-full w-full select-none outline-none focus-visible:ring-2 focus-visible:ring-[#06b6d4]/50 ${className}`.trim()}
    >
      {webglFailed || reducedMotion ? (
        <div className="relative h-full w-full">
          {images.map((item, idx) => (
            <img
              key={`${item.src}-${idx}`}
              src={item.src}
              alt={item.alt || 'Manatec Mobility vehicle'}
              loading={idx === 0 ? 'eager' : 'lazy'}
              decoding="async"
              draggable={false}
              className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-700 ${
                idx === activeIndex ? 'opacity-100' : 'pointer-events-none opacity-0'
              } ${isDark ? 'brightness-105 contrast-[1.03]' : 'contrast-[1.04]'}`}
            />
          ))}
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={`block h-full w-full ${
            isDark ? 'brightness-105 contrast-[1.03]' : 'contrast-[1.04]'
          }`}
        />
      )}
    </div>
  );
}
