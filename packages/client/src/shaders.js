// @ts-check
/**
 * Shaders del renderer WebGL2 (GLSL ES 3.00): un solo programa con instancing.
 * El vertex coloca el quad unitario por instancia (posición/centro y tamaño en
 * metros) y replica la fórmula de camera-math.js con uniforms (viewport en
 * píxeles, cámara en metros, escala píxeles/metro). El fragment dibuja el
 * círculo (forma = 1) con distancia al centro normalizada y borde suavizado
 * con fwidth; forma = 0 muestrea el atlas tal cual. createProgram compila y
 * enlaza; ante error lanza con el log del driver para mostrarlo en el overlay.
 */

export const VERTEX_SOURCE = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aPosM;
layout(location = 2) in vec2 aSizeM;
layout(location = 3) in vec4 aUv;
layout(location = 4) in vec4 aColor;
layout(location = 5) in float aShape;
uniform vec2 uViewportPx;
uniform vec2 uCameraM;
uniform float uPpm;
out vec2 vUv;
out vec4 vColor;
out vec2 vLocalM;
out vec2 vHalfM;
out float vShape;
void main() {
  vec2 localM = (aCorner - 0.5) * aSizeM;
  vec2 worldM = aPosM + localM;
  vec2 screenPx = (worldM - uCameraM) * uPpm + uViewportPx * 0.5;
  gl_Position = vec4(
    screenPx.x / uViewportPx.x * 2.0 - 1.0,
    1.0 - screenPx.y / uViewportPx.y * 2.0,
    0.0,
    1.0
  );
  vUv = mix(aUv.xy, aUv.zw, aCorner);
  vColor = aColor;
  vLocalM = localM;
  vHalfM = aSizeM * 0.5;
  vShape = aShape;
}`;

export const FRAGMENT_SOURCE = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
in vec2 vLocalM;
in vec2 vHalfM;
in float vShape;
uniform sampler2D uAtlas;
out vec4 outColor;
void main() {
  vec4 color = vColor * texture(uAtlas, vUv);
  if (vShape > 0.5) {
    float d = length(vLocalM / vHalfM);
    float edge = fwidth(d) * 1.5;
    color.a *= 1.0 - smoothstep(1.0 - edge, 1.0, d);
  }
  outColor = color;
}`;

/**
 * @param {WebGL2RenderingContext} gl
 * @param {number} type
 * @param {string} source
 * @returns {WebGLShader}
 */
function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('no se pudo crear el shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || '(sin log del driver)';
    gl.deleteShader(shader);
    throw new Error(`error de compilación de shader: ${log}`);
  }
  return shader;
}

/**
 * Compila vertex + fragment y enlaza el programa.
 * @param {WebGL2RenderingContext} gl
 * @param {string} vsSource
 * @param {string} fsSource
 * @returns {WebGLProgram}
 */
export function createProgram(gl, vsSource, fsSource) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  const program = gl.createProgram();
  if (!program) throw new Error('no se pudo crear el programa');
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || '(sin log del driver)';
    gl.deleteProgram(program);
    throw new Error(`error de enlace de programa: ${log}`);
  }
  return program;
}
