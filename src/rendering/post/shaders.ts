/** GLSL of the classic post pass (`classicPost.ts`). Every pass is one triangle over the target. */

export const FULLSCREEN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`

/**
 * Depth-buffer value → distance along the view axis, for either kind of buffer
 * (`rendering/depthBuffer.ts`). `uDepthA` / `uDepthB` are the projection's own z terms when it is
 * reversed; under log depth `uDepthA` is log2(far + 1), the scale of three's `logdepthbuf` chunks.
 */
const DEPTH = /* glsl */ `
  uniform highp sampler2D uDepth;
  uniform float uDepthA;
  uniform float uDepthB;
  #ifdef LOG_DEPTH
    float viewDistance(float d) { return exp2(d * uDepthA) - 1.0; }
    bool isBackground(float d) { return d >= 1.0; }
  #else
    float viewDistance(float d) { return uDepthB / (d + uDepthA); }
    bool isBackground(float d) { return d <= 0.0; }
  #endif`

/** Interleaved gradient noise (Jimenez 2014): a fixed per-pixel value whose pattern a small blur removes. */
const NOISE = /* glsl */ `
  float gradientNoise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`

/**
 * Ambient obscurance at half resolution, after McGuire et al. 2012 (Scalable Ambient Obscurance):
 * samples on a spiral around the pixel, each counted by how far it stands above the surface's
 * tangent plane and how near it is. Surface normals come from the depth buffer, so the scene is
 * drawn once. Writes (openness, view distance); the distance steers the blur and the upsampling.
 */
export const AO_FRAGMENT = /* glsl */ `
  ${DEPTH}
  ${NOISE}
  uniform vec2 uFocal; // projection scale, x and y
  uniform float uRadius;
  uniform float uStrength;
  const float MAX_PIXELS = 96.0; // a radius that covers the screen would only thrash the texture cache

  vec3 viewPoint(ivec2 texel, ivec2 size) {
    texel = clamp(texel, ivec2(0), size - 1);
    float z = viewDistance(texelFetch(uDepth, texel, 0).r);
    vec2 ndc = (vec2(texel) + 0.5) / vec2(size) * 2.0 - 1.0;
    return vec3(ndc * z / uFocal, -z);
  }

  void main() {
    ivec2 size = textureSize(uDepth, 0);
    ivec2 texel = min(ivec2(gl_FragCoord.xy) * 2, size - 1);
    float d = texelFetch(uDepth, texel, 0).r;
    vec3 p = viewPoint(texel, size);
    gl_FragColor = vec4(1.0, -p.z, 0.0, 1.0);
    if (isBackground(d)) return;

    float pixels = min(uRadius * uFocal.y * 0.5 * float(size.y) / -p.z, MAX_PIXELS);
    if (pixels < 1.5) return; // too far away for a contact to show
    float radius = pixels * -p.z / (uFocal.y * 0.5 * float(size.y));

    // of the two neighbours along each axis, the one on the same surface is the nearer in depth
    vec3 l = p - viewPoint(texel - ivec2(1, 0), size);
    vec3 r = viewPoint(texel + ivec2(1, 0), size) - p;
    vec3 b = p - viewPoint(texel - ivec2(0, 1), size);
    vec3 t = viewPoint(texel + ivec2(0, 1), size) - p;
    vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));

    float spin = 6.2831853 * gradientNoise(gl_FragCoord.xy);
    float sum = 0.0;
    for (int i = 0; i < AO_SAMPLES; i++) {
      float along = (float(i) + 0.5) / float(AO_SAMPLES);
      float angle = along * AO_TURNS * 6.2831853 + spin;
      vec3 v = (viewPoint(texel + ivec2(along * pixels * vec2(cos(angle), sin(angle))), size) - p) / radius;
      float near = max(1.0 - dot(v, v), 0.0);
      sum += near * near * near * max(dot(v, n) - 0.03, 0.0) / (dot(v, v) + 0.01);
    }
    gl_FragColor.r = max(0.0, 1.0 - uStrength * sum * 5.0 / float(AO_SAMPLES));
  }`

/** One direction of a 9-tap blur that does not cross from one surface to another. */
export const AO_BLUR_FRAGMENT = /* glsl */ `
  uniform sampler2D uAo;
  uniform ivec2 uStep;
  uniform float uRadius;
  void main() {
    ivec2 size = textureSize(uAo, 0);
    ivec2 texel = ivec2(gl_FragCoord.xy);
    vec2 here = texelFetch(uAo, texel, 0).rg;
    // a floor seen at a slant recedes from texel to texel: that much is still the same surface
    float slope = min(
      abs(texelFetch(uAo, min(texel + uStep, size - 1), 0).g - here.g),
      abs(texelFetch(uAo, max(texel - uStep, ivec2(0)), 0).g - here.g));
    float sum = here.r;
    float weight = 1.0;
    for (int i = -4; i <= 4; i++) {
      if (i == 0) continue;
      vec2 s = texelFetch(uAo, clamp(texel + uStep * i, ivec2(0), size - 1), 0).rg;
      float reach = abs(float(i));
      float w = exp(-reach * reach / 8.0) * exp(-abs(s.g - here.g) / (0.25 * uRadius + reach * slope + 1e-5));
      sum += s.r * w;
      weight += w;
    }
    gl_FragColor = vec4(sum / weight, here.g, 0.0, 1.0);
  }`

const TRANSFER = /* glsl */ `
  vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
  vec3 toDisplay(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }`

/**
 * What is bright enough to glow, at half resolution, with a soft knee so nothing switches on.
 * Reflections of the (white) lamps are mostly left out by taking most of the grey from a colour:
 * a stain or a fluorescence is saturated, a highlight is not.
 */
export const BLOOM_SOURCE_FRAGMENT = /* glsl */ `
  ${TRANSFER}
  uniform sampler2D uColor;
  uniform float uThreshold;
  varying vec2 vUv;
  void main() {
    vec3 c = toLinear(texture(uColor, vUv).rgb);
    c -= 0.8 * min(c.r, min(c.g, c.b));
    float peak = max(c.r, max(c.g, c.b));
    float knee = 0.5 * uThreshold;
    float soft = clamp(peak - uThreshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 1e-4);
    gl_FragColor = vec4(c * max(soft, peak - uThreshold) / max(peak, 1e-4), 1.0);
  }`

/** Dual filter (Bjørge 2015), down: five taps to the next, half as wide, level. */
export const BLOOM_DOWN_FRAGMENT = /* glsl */ `
  uniform sampler2D uSource;
  varying vec2 vUv;
  void main() {
    vec2 h = 0.5 / vec2(textureSize(uSource, 0));
    vec3 c = texture(uSource, vUv).rgb * 4.0;
    c += texture(uSource, vUv - h).rgb + texture(uSource, vUv + h).rgb;
    c += texture(uSource, vUv + vec2(h.x, -h.y)).rgb + texture(uSource, vUv + vec2(-h.x, h.y)).rgb;
    gl_FragColor = vec4(c / 8.0, 1.0);
  }`

/** Dual filter, up: eight taps, added to the sharper level it lands on. */
export const BLOOM_UP_FRAGMENT = /* glsl */ `
  uniform sampler2D uSource;
  varying vec2 vUv;
  void main() {
    vec2 h = 0.5 / vec2(textureSize(uSource, 0));
    vec3 c = texture(uSource, vUv + vec2(-2.0 * h.x, 0.0)).rgb + texture(uSource, vUv + vec2(2.0 * h.x, 0.0)).rgb;
    c += texture(uSource, vUv + vec2(0.0, -2.0 * h.y)).rgb + texture(uSource, vUv + vec2(0.0, 2.0 * h.y)).rgb;
    c += 2.0 * (texture(uSource, vUv + h).rgb + texture(uSource, vUv - h).rgb);
    c += 2.0 * (texture(uSource, vUv + vec2(h.x, -h.y)).rgb + texture(uSource, vUv + vec2(-h.x, h.y)).rgb);
    gl_FragColor = vec4(c / 12.0, 1.0);
  }`

/**
 * The scene, shaded by the AO and lit by the bloom, to the canvas. The scene's colours arrive as
 * they would have gone to the screen (tone-mapped per material, sRGB), so a pixel that neither
 * effect touches leaves exactly as it came.
 */
export const COMPOSITE_FRAGMENT = /* glsl */ `
  ${TRANSFER}
  ${NOISE}
  uniform sampler2D uColor;
  #ifdef USE_AO
    ${DEPTH}
    uniform sampler2D uAo;
    uniform float uRadius;
    uniform vec2 uFog; // near, far
    float openness(ivec2 texel) {
      float d = texelFetch(uDepth, texel, 0).r;
      if (isBackground(d)) return 1.0;
      float z = viewDistance(d);
      // texel 2i of the frame is texel i of the half-size map
      ivec2 base = texel / 2;
      vec2 f = vec2(texel - base * 2) * 0.5;
      ivec2 last = textureSize(uAo, 0) - 1;
      float sum = 0.0;
      float weight = 0.0;
      for (int i = 0; i < 4; i++) {
        ivec2 o = ivec2(i & 1, i >> 1);
        vec2 s = texelFetch(uAo, min(base + o, last), 0).rg;
        vec2 b = mix(1.0 - f, f, vec2(o));
        float w = (b.x * b.y + 1e-3) * exp(-abs(s.g - z) / (0.25 * uRadius)) + 1e-6;
        sum += s.r * w;
        weight += w;
      }
      // what fades into the fog takes its shading with it
      return mix(sum / weight, 1.0, smoothstep(uFog.x, uFog.y, z));
    }
  #endif
  #ifdef USE_BLOOM
    uniform sampler2D uBloom;
    uniform float uBloomStrength;
  #endif
  varying vec2 vUv;
  void main() {
    ivec2 texel = ivec2(gl_FragCoord.xy);
    vec3 c = toLinear(texelFetch(uColor, texel, 0).rgb);
    float dither = 0.0;
    #ifdef USE_AO
      c *= openness(texel);
    #endif
    #ifdef USE_BLOOM
      vec3 glow = texture(uBloom, vUv).rgb * uBloomStrength;
      c += glow * (1.0 - c); // screen: a glow never clips what it falls on
      // a wide, faint gradient over black shows its 8-bit steps
      dither = max(glow.r, max(glow.g, glow.b)) > 1e-5 ? (gradientNoise(gl_FragCoord.xy) - 0.5) / 255.0 : 0.0;
    #endif
    gl_FragColor = vec4(toDisplay(c) + dither, 1.0);
  }`
