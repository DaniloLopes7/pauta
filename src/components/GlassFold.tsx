import { useEffect, useRef } from "react";

type GlassFoldProps = {
  speed?: number;
  scale?: number;
  noise?: number;
  className?: string;
};

type Vec3 = [number, number, number];

type Palette = {
  c1: Vec3;
  c2: Vec3;
  c3: Vec3;
  light: number;
};

const VERTEX = `
  attribute vec2 position;
  varying vec2 vUv;
  void main() {
    vUv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const FRAGMENT = `
  precision highp float;

  uniform float u_time;
  uniform vec3 u_color1;
  uniform vec3 u_color2;
  uniform vec3 u_color3;
  uniform float u_light;
  uniform float u_scale;
  uniform float u_noise;
  uniform vec2 u_resolution;
  varying vec2 vUv;

  float grain(vec2 st) {
    return fract(sin(dot(st, vec2(12.9898, 78.233))) * 43758.5453);
  }

  vec2 centered(vec2 uv) {
    vec2 p = uv - 0.5;
    p.x *= u_resolution.x / max(u_resolution.y, 1.0);
    return p;
  }

  mat2 rot(float a) {
    float s = sin(a);
    float c = cos(a);
    return mat2(c, -s, s, c);
  }

  vec3 shade(vec2 uv, float time) {
    vec2 q = rot(0.6) * centered(uv) * 2.0 * u_scale;
    float t = time * 0.6;
    float pixel = 2.0 * u_scale / max(u_resolution.y, 1.0);

    float vignette = mix(0.45, 0.94, u_light);
    vec3 color = mix(u_color2, u_color2 * vignette, clamp(length(centered(uv)) * 1.3, 0.0, 1.0));

    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float bend = mod(fi, 2.0) * 2.0 - 1.0;

      float crease = (fi - 2.5) * 0.4
                   + 0.26 * sin(q.x * (1.05 + 0.12 * fi) + fi * 1.9 + t * (0.25 + 0.05 * fi))
                   + 0.1 * bend * q.x * q.x;
      float s = q.y - crease;
      float pane = smoothstep(-pixel, pixel, s);
      float back = max(s, 0.0);

      float body = exp(-back * 1.7);
      float fresnel = exp(-back * 8.0);
      float rim = exp(-back * 80.0);
      float inner = exp(-pow((back - 0.045) / 0.014, 2.0));
      float bloom = exp(-abs(s) * 20.0);

      vec3 tint = mix(u_color1, u_color3, clamp(fresnel * 0.6 + 0.08 + 0.14 * sin(fi * 2.1 + q.x * 0.8 + t * 0.2), 0.0, 1.0));
      vec3 light = tint * pane * (body * 0.42 + fresnel * 0.4)
                 + u_color3 * (pane * (rim * 0.6 + inner * 0.12) + bloom * 0.1);

      vec3 screened = color + light * (1.0 - color);

      float amount = clamp(max(max(light.r, light.g), light.b), 0.0, 1.0);
      vec3 inked = mix(color, mix(u_color1, u_color3, clamp(amount * 1.2, 0.0, 1.0)), amount * 0.75);

      color = mix(screened, inked, u_light);
    }

    return clamp(color, 0.0, 1.0);
  }

  void main() {
    vec3 color = shade(vUv, u_time);
    if (u_noise > 0.001) {
      float g = grain(vUv * 200.0 + u_time * 0.1);
      color *= 1.0 - u_noise * 0.4 + u_noise * g * 0.4;
    }
    gl_FragColor = vec4(color, 1.0);
  }
`;

function parseColor(value: string, fallback: Vec3): Vec3 {
  const text = value.trim();
  const hex = text.startsWith("#") ? text.slice(1) : null;
  if (hex && (hex.length === 3 || hex.length === 6)) {
    const full =
      hex.length === 3
        ? hex
            .split("")
            .map((char) => char + char)
            .join("")
        : hex;
    const number = parseInt(full, 16);
    if (!Number.isNaN(number)) {
      return [
        ((number >> 16) & 255) / 255,
        ((number >> 8) & 255) / 255,
        (number & 255) / 255,
      ];
    }
  }
  const rgb = text.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (rgb) {
    return [Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255];
  }
  return fallback;
}

function mix(a: Vec3, b: Vec3, amount: number): Vec3 {
  return [
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
  ];
}

function luminance([r, g, b]: Vec3): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function themePalette(): Palette {
  const styles = getComputedStyle(document.documentElement);
  const bg = parseColor(styles.getPropertyValue("--bg"), [0.97, 0.97, 0.96]);
  const accent = parseColor(styles.getPropertyValue("--accent"), [0, 0.45, 0.7]);
  const light = luminance(bg) >= 0.5;
  if (light) {
    return {
      c1: mix(bg, accent, 0.32),
      c2: bg,
      c3: accent,
      light: 1,
    };
  }
  return {
    c1: mix(bg, accent, 0.55),
    c2: bg,
    c3: mix(accent, [1, 1, 1], 0.35),
    light: 0,
  };
}

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) {
    return null;
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function GlassFold({
  speed = 0.35,
  scale = 1,
  noise = 0.1,
  className,
}: GlassFoldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settings = useRef({ speed, scale, noise });
  settings.current = { speed, scale, noise };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const gl = canvas.getContext("webgl", { antialias: false, alpha: false });
    if (!gl) {
      return;
    }
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) {
      return;
    }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      return;
    }
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const u = {
      time: uniform("u_time"),
      color1: uniform("u_color1"),
      color2: uniform("u_color2"),
      color3: uniform("u_color3"),
      light: uniform("u_light"),
      scale: uniform("u_scale"),
      noise: uniform("u_noise"),
      resolution: uniform("u_resolution"),
    };

    let target = themePalette();
    let current: Palette = {
      c1: [...target.c1],
      c2: [...target.c2],
      c3: [...target.c3],
      light: target.light,
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
    };

    let elapsed = 0;
    let last: number | null = null;
    let frame = 0;

    const draw = (now: number) => {
      const config = settings.current;
      const dt = last === null ? 0 : Math.min((now - last) / 1000, 0.1);
      if (last !== null) {
        elapsed += dt * config.speed;
      }
      last = now;

      const ease = 1 - Math.exp(-dt * 7);
      current = {
        c1: mix(current.c1, target.c1, ease),
        c2: mix(current.c2, target.c2, ease),
        c3: mix(current.c3, target.c3, ease),
        light: current.light + (target.light - current.light) * ease,
      };

      resize();
      gl.uniform1f(u.time, elapsed);
      gl.uniform3fv(u.color1, current.c1);
      gl.uniform3fv(u.color2, current.c2);
      gl.uniform3fv(u.color3, current.c3);
      gl.uniform1f(u.light, current.light);
      gl.uniform1f(u.scale, config.scale);
      gl.uniform1f(u.noise, config.noise);
      gl.uniform2f(u.resolution, canvas.width, canvas.height);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    const loop = (now: number) => {
      if (!document.hidden) {
        draw(now);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    const themeObserver = new MutationObserver(() => {
      target = themePalette();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    return () => {
      cancelAnimationFrame(frame);
      themeObserver.disconnect();
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className}
      style={{ display: "block", width: "100%", height: "100%" }}
    />
  );
}
