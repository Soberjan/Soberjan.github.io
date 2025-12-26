const n_dels = 128;
const step = 2 / n_dels;

function initBuffers(gl, n_dels, t, verticies, normals) {
  const positionBuffer = initPositionBuffer(gl, n_dels, verticies);

  const indexBuffer = initIndexBuffer(gl, n_dels);

  const normalBuffer = initNormalBuffer(gl, normals);

  return {
    position: positionBuffer,
    normal: normalBuffer,
    indices: indexBuffer,
  };
}

function initPositionBuffer(gl, n_dels, verticies) {
  
  const positionBuffer = gl.createBuffer();
  
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verticies), gl.STATIC_DRAW);

  return positionBuffer;
}

function initIndexBuffer(gl, n_dels) {
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);

  let indices = []
  for (var i = 0; i < n_dels; i++)
    for (var j = 0; j < n_dels; j++) {
      indices.push(i * (n_dels + 1) + j, i * (n_dels + 1) + j + 1, (i + 1) * (n_dels + 1) + j + 1);
      indices.push(i * (n_dels + 1) + j, (i + 1) * (n_dels + 1) + j + 1, (i + 1) * (n_dels + 1) + j);
    }

  gl.bufferData(
    gl.ELEMENT_ARRAY_BUFFER,
    new Uint16Array(indices),
    gl.STATIC_DRAW,
  );

  return indexBuffer;
}

function initNormalBuffer(gl, vertexNormals) {
  const normalBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);

  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array(vertexNormals),
    gl.STATIC_DRAW,
  );

  return normalBuffer;
}

export { initBuffers }; 