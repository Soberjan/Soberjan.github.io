import { initBuffers } from "./init-buffers.js";
import { drawScene } from "./draw-scene.js";

let deltaTime = 0;
const n_dels = 32;
let gravity;

main();

function main() {
  const checkbox = document.getElementById("gravity-checkbox");
  gravity = checkbox.checked ? -1.0 : 0.0;

  checkbox.addEventListener("change", () => {
    gravity = checkbox.checked ? -1.0 : 0.0;
    console.log("Gravity:", gravity);
  });

  const canvas = document.querySelector("#gl-canvas");
  const gl = canvas.getContext("webgl");

  if (gl === null) {
    alert("Unable to initialize WebGL. Your browser or machine may not support it.");
    return;
  }

  const vsSource = `
  attribute vec4 aVertexPosition;
  attribute vec3 aVertexNormal;

  uniform mat4 uNormalMatrix;
  uniform mat4 uModelViewMatrix;
  uniform mat4 uProjectionMatrix;

  varying highp vec3 vLighting;

  void main(void) {
    gl_Position = uProjectionMatrix * uModelViewMatrix * aVertexPosition;

    highp vec3 ambientLight = vec3(0.5, 0.5, 0.5);
    highp vec3 directionalLightColor = vec3(1.0, 1.0, 1.0);
    highp vec3 directionalVector = normalize(vec3(0.85, -0.4, 0.0));

    highp vec4 transformedNormal = normalize(uNormalMatrix * vec4(aVertexNormal, 1.0));

    highp float directional = max(dot(transformedNormal.xyz, directionalVector), 0.0);
    vLighting = ambientLight + (directionalLightColor * directional);
  }
  `;

  const fsSource = `
    varying highp vec3 vLighting;

    void main(void) {
      gl_FragColor = vec4(vec3(1.0, 1.0, 1.0) * vLighting, 1.0);
    }
  `;

  const shaderProgram = initShaderProgram(gl, vsSource, fsSource);

  const programInfo = {
    program: shaderProgram,
    attribLocations: {
      vertexPosition: gl.getAttribLocation(shaderProgram, "aVertexPosition"),
      vertexNormal: gl.getAttribLocation(shaderProgram, "aVertexNormal"),
    },
    uniformLocations: {
      projectionMatrix: gl.getUniformLocation(shaderProgram, "uProjectionMatrix"),
      modelViewMatrix: gl.getUniformLocation(shaderProgram, "uModelViewMatrix"),
      normalMatrix: gl.getUniformLocation(shaderProgram, "uNormalMatrix"),
    },
  };

  const step = 2 / n_dels;
  const n_vertices = (n_dels + 1) * (n_dels + 1);

  let verticies = [];
  for (let i = 0; i < n_dels + 1; i++)
    for (let j = 0; j < n_dels + 1; j++)
      verticies.push(-1 + i * step, -1.0, -1 + j * step);

  let velocities = [];
  for (let i = 0; i < n_vertices; i++) velocities.push(0, 0, 0);

  let normals = updateNormals(verticies, n_vertices);

  // masses здесь используются как inverseMass (0 = закреплено)
  let masses = [];
  for (let i = 0; i < n_vertices; i++) {
    if (verticies[3 * i] == 0 && verticies[3 * i + 2] == 0) masses.push(0); // центр кинематический
    else if (verticies[3 * i] == -1 && verticies[3 * i + 2] == -1) masses.push(0);
    else if (verticies[3 * i] == -1 && verticies[3 * i + 2] == 1) masses.push(0);
    else if (verticies[3 * i] == 1 && verticies[3 * i + 2] == -1) masses.push(0);
    else if (verticies[3 * i] == 1 && verticies[3 * i + 2] == 1) masses.push(0);
    else masses.push(0.5);
  }

  const centerI = Math.floor(n_dels / 2);
  const centerJ = Math.floor(n_dels / 2);
  const centerVertexId = centerI * (n_dels + 1) + centerJ;
  const centerYIndex = 3 * centerVertexId + 1;

  const centerBaseY = verticies[centerYIndex];

  let then = 0;
  function render(now) {
    now *= 0.001;

    deltaTime = Math.min(1 / 30, now - then);
    then = now;

    verticies[centerYIndex] = centerBaseY + 0.5 * Math.cos(now);

    applyForceToVelocity(velocities, masses, n_vertices);

    let new_positions = applyVelocities(verticies, velocities, masses, n_vertices);

    projectConstraints(new_positions, masses);

    updateVelocity(velocities, verticies, new_positions, masses, n_vertices);

    verticies = new_positions;

    normals = updateNormals(verticies, n_vertices);

    const buffers = initBuffers(gl, n_dels, now, verticies, normals);
    drawScene(gl, programInfo, buffers, n_dels);

    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
}

function initShaderProgram(gl, vsSource, fsSource) {
  const vertexShader = loadShader(gl, gl.VERTEX_SHADER, vsSource);
  const fragmentShader = loadShader(gl, gl.FRAGMENT_SHADER, fsSource);

  const shaderProgram = gl.createProgram();
  gl.attachShader(shaderProgram, vertexShader);
  gl.attachShader(shaderProgram, fragmentShader);
  gl.linkProgram(shaderProgram);

  if (!gl.getProgramParameter(shaderProgram, gl.LINK_STATUS)) {
    alert(`Unable to initialize the shader program: ${gl.getProgramInfoLog(shaderProgram)}`);
    return null;
  }

  return shaderProgram;
}

function loadShader(gl, type, source) {
  const shader = gl.createShader(type);

  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    alert(`An error occurred compiling the shaders: ${gl.getShaderInfoLog(shader)}`);
    gl.deleteShader(shader);
    return null;
  }

  return shader;
}

const SOLVER_ITERS = 10;

const STRETCH_K = 0.92;
const BEND_K = 0.25;

const VEL_DAMP = 0.995;


function iterStiffness(k, iters) {
  return 1 - Math.pow(1 - k, 1 / iters);
}

function applyForceToVelocity(velocities, invMasses, n_vertices) {
  const gAcc = gravity * 3.0;
  for (let i = 0; i < n_vertices; i++) {
    const w = invMasses[i];
    const base = 3 * i;

    if (w === 0) {
      velocities[base] = 0;
      velocities[base + 1] = 0;
      velocities[base + 2] = 0;
      continue;
    }

    velocities[base + 1] += gAcc * deltaTime;

    velocities[base] *= VEL_DAMP;
    velocities[base + 1] *= VEL_DAMP;
    velocities[base + 2] *= VEL_DAMP;
  }
}

function applyVelocities(vertices, velocities, invMasses, n_vertices) {
  const new_positions = Array.from(vertices);
  for (let i = 0; i < n_vertices; i++) {
    if (invMasses[i] === 0) continue;
    const base = 3 * i;
    new_positions[base] = vertices[base] + deltaTime * velocities[base];
    new_positions[base + 1] = vertices[base + 1] + deltaTime * velocities[base + 1];
    new_positions[base + 2] = vertices[base + 2] + deltaTime * velocities[base + 2];
  }
  return new_positions;
}

function projectConstraints(positions, invMasses) {
  const N = n_dels + 1;
  const d = 2 / n_dels;

  const kStretchIter = iterStiffness(STRETCH_K, SOLVER_ITERS);
  const kBendIter = iterStiffness(BEND_K, SOLVER_ITERS);

  function vid(i, j) {
    return i * N + j;
  }

  function solveDistance(idA, idB, restLen, kIter) {
    const w1 = invMasses[idA];
    const w2 = invMasses[idB];
    const wsum = w1 + w2;
    if (wsum === 0) return;

    const a = 3 * idA;
    const b = 3 * idB;

    const ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
    const bx = positions[b], by = positions[b + 1], bz = positions[b + 2];

    const dx = ax - bx, dy = ay - by, dz = az - bz;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-9) return;

    const C = len - restLen;
    const s = (C / wsum) * kIter;

    const nx = dx / len, ny = dy / len, nz = dz / len;

    if (w1 > 0) {
      positions[a] -= w1 * s * nx;
      positions[a + 1] -= w1 * s * ny;
      positions[a + 2] -= w1 * s * nz;
    }
    if (w2 > 0) {
      positions[b] += w2 * s * nx;
      positions[b + 1] += w2 * s * ny;
      positions[b + 2] += w2 * s * nz;
    }
  }

  for (let it = 0; it < SOLVER_ITERS; it++) {
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const a = vid(i, j);

        if (j + 1 < N) {
          const b = vid(i, j + 1);
          solveDistance(a, b, d, kStretchIter);
        }
        if (i + 1 < N) {
          const c = vid(i + 1, j);
          solveDistance(a, c, d, kStretchIter);
        }
      }
    }

    const diag = Math.hypot(d, d);
    for (let i = 0; i < N - 1; i++) {
      for (let j = 0; j < N - 1; j++) {
        const a = vid(i, j);
        const dId = vid(i + 1, j + 1);
        solveDistance(a, dId, diag, kStretchIter);
      }
    }

    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const a = vid(i, j);
        if (j + 2 < N) {
          const b2 = vid(i, j + 2);
          solveDistance(a, b2, 2 * d, kBendIter);
        }
        if (i + 2 < N) {
          const c2 = vid(i + 2, j);
          solveDistance(a, c2, 2 * d, kBendIter);
        }
      }
    }
  }
}

function updateVelocity(velocities, old_pos, new_pos, invMasses, n_vertices) {
  const invDt = deltaTime > 1e-9 ? 1 / deltaTime : 0;
  for (let i = 0; i < n_vertices; i++) {
    const base = 3 * i;

    if (invMasses[i] === 0) {
      velocities[base] = 0;
      velocities[base + 1] = 0;
      velocities[base + 2] = 0;
      continue;
    }

    velocities[base] = (new_pos[base] - old_pos[base]) * invDt;
    velocities[base + 1] = (new_pos[base + 1] - old_pos[base + 1]) * invDt;
    velocities[base + 2] = (new_pos[base + 2] - old_pos[base + 2]) * invDt;
  }
}

function length(x1, y1, z1, x2, y2, z2) {
  return ((x2 - x1) ** 2 + (y2 - y1) ** 2 + (z2 - z1) ** 2) ** 0.5;
}

function updateNormals(positions, n_vertices) {
  let normals = new Array(3 * n_vertices).fill(0);

  for (let i = 0; i < n_dels; i++)
    for (let j = 0; j < n_dels; j++) {
      let self_coords = [
        positions[i * (n_dels + 1) * 3 + 3 * j],
        positions[i * (n_dels + 1) * 3 + 3 * j + 1],
        positions[i * (n_dels + 1) * 3 + 3 * j + 2],
      ];
      let right_coords = [
        positions[i * (n_dels + 1) * 3 + 3 * (j + 1)],
        positions[i * (n_dels + 1) * 3 + 3 * (j + 1) + 1],
        positions[i * (n_dels + 1) * 3 + 3 * (j + 1) + 2],
      ];
      let up_coords = [
        positions[(i + 1) * (n_dels + 1) * 3 + 3 * j],
        positions[(i + 1) * (n_dels + 1) * 3 + 3 * j + 1],
        positions[(i + 1) * (n_dels + 1) * 3 + 3 * j + 2],
      ];
      let upright_coords = [
        positions[(i + 1) * (n_dels + 1) * 3 + 3 * (j + 1)],
        positions[(i + 1) * (n_dels + 1) * 3 + 3 * (j + 1) + 1],
        positions[(i + 1) * (n_dels + 1) * 3 + 3 * (j + 1) + 2],
      ];

      let normal_lower = crossProduct(
        vectorDiff(upright_coords, self_coords),
        vectorDiff(right_coords, self_coords)
      );
      for (let q = 0; q < 3; q++) {
        normals[i * (n_dels + 1) * 3 + 3 * j + q] += normal_lower[q];
        normals[i * (n_dels + 1) * 3 + 3 * (j + 1) + q] += normal_lower[q];
        normals[(i + 1) * (n_dels + 1) * 3 + 3 * (j + 1) + q] += normal_lower[q];
      }

      let normal_upper = crossProduct(
        vectorDiff(up_coords, self_coords),
        vectorDiff(upright_coords, self_coords)
      );
      for (let q = 0; q < 3; q++) {
        normals[i * (n_dels + 1) * 3 + 3 * j + q] += normal_upper[q];
        normals[(i + 1) * (n_dels + 1) * 3 + 3 * j + q] += normal_upper[q];
        normals[(i + 1) * (n_dels + 1) * 3 + 3 * (j + 1) + q] += normal_upper[q];
      }
    }

  for (let i = 0; i < n_vertices; i++) {
    let l = length(normals[3 * i], normals[3 * i + 1], normals[3 * i + 2], 0, 0, 0);
    if (l < 1e-9) l = 1; // защита от деления на 0
    normals[3 * i] /= l;
    normals[3 * i + 1] /= l;
    normals[3 * i + 2] /= l;
  }

  return normals;
}

function vectorDiff(vec1, vec2) {
  return [vec1[0] - vec2[0], vec1[1] - vec2[1], vec1[2] - vec2[2]];
}

function crossProduct(vec1, vec2) {
  return [
    vec1[1] * vec2[2] - vec1[2] * vec2[1],
    vec1[2] * vec2[0] - vec1[0] * vec2[2],
    vec1[0] * vec2[1] - vec1[1] * vec2[0],
  ];
}
