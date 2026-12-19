import * as THREE from 'three';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  r: number;
  g: number;
  b: number;
}

const MAX_PARTICLES = 240;
const MAX_SKID_SEGMENTS = 380;

export class RaceEffectsSystem {
  readonly group = new THREE.Group();
  private particles: Particle[];
  private cursor = 0;

  private pPositions: Float32Array;
  private pColors: Float32Array;
  private pSizes: Float32Array;
  private pGeo: THREE.BufferGeometry;
  private pMat: THREE.PointsMaterial;
  private points: THREE.Points;

  // Skidmark ribbon segments (each segment = 2 triangles = 6 vertices)
  private skidPositions: Float32Array;
  private skidAlphas: Float32Array;
  private skidCursor = 0;
  private skidGeo: THREE.BufferGeometry;
  private skidMat: THREE.MeshBasicMaterial;
  private skidMesh: THREE.Mesh;

  constructor(smokeTexture: THREE.Texture) {
    this.particles = [];
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        size: 1,
        r: 1,
        g: 1,
        b: 1,
      });
    }

    this.pPositions = new Float32Array(MAX_PARTICLES * 3);
    this.pColors = new Float32Array(MAX_PARTICLES * 3);
    this.pSizes = new Float32Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pPositions[i * 3 + 1] = -200;
    }

    this.pGeo = new THREE.BufferGeometry();
    this.pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPositions, 3));
    this.pGeo.setAttribute('color', new THREE.BufferAttribute(this.pColors, 3));
    this.pGeo.setAttribute('size', new THREE.BufferAttribute(this.pSizes, 1));

    this.pMat = new THREE.PointsMaterial({
      size: 1.55,
      map: smokeTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.points = new THREE.Points(this.pGeo, this.pMat);
    this.points.frustumCulled = false;
    this.group.add(this.points);

    // Pooled skidmark ribbon buffer
    this.skidPositions = new Float32Array(MAX_SKID_SEGMENTS * 6 * 3);
    this.skidAlphas = new Float32Array(MAX_SKID_SEGMENTS * 6);
    for (let i = 0; i < MAX_SKID_SEGMENTS * 6; i++) {
      this.skidPositions[i * 3 + 1] = -200;
    }

    this.skidGeo = new THREE.BufferGeometry();
    this.skidGeo.setAttribute('position', new THREE.BufferAttribute(this.skidPositions, 3));

    this.skidMat = new THREE.MeshBasicMaterial({
      color: 0x111113,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      side: THREE.DoubleSide,
    });

    this.skidMesh = new THREE.Mesh(this.skidGeo, this.skidMat);
    this.skidMesh.frustumCulled = false;
    this.group.add(this.skidMesh);
  }

  emitSmoke(x: number, y: number, z: number, vx = 0, vz = 0, tint = 0.88): void {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = x + (Math.random() - 0.5) * 0.25;
    p.y = y + 0.14;
    p.z = z + (Math.random() - 0.5) * 0.25;
    p.vx = vx * 0.12 + (Math.random() - 0.5) * 1.1;
    p.vy = 0.9 + Math.random() * 1.2;
    p.vz = vz * 0.12 + (Math.random() - 0.5) * 1.1;
    p.age = 0;
    p.life = 0.55 + Math.random() * 0.35;
    p.size = 1.4;
    p.r = tint;
    p.g = tint * 0.97;
    p.b = tint * 0.93;
  }

  emitDust(x: number, y: number, z: number, vx = 0, vz = 0): void {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = x + (Math.random() - 0.5) * 0.4;
    p.y = y + 0.16;
    p.z = z + (Math.random() - 0.5) * 0.4;
    p.vx = vx * 0.16 + (Math.random() - 0.5) * 1.6;
    p.vy = 1.1 + Math.random() * 1.5;
    p.vz = vz * 0.16 + (Math.random() - 0.5) * 1.6;
    p.age = 0;
    p.life = 0.5 + Math.random() * 0.3;
    p.size = 1.8;
    p.r = 0.78;
    p.g = 0.63;
    p.b = 0.46;
  }

  emitSparks(x: number, y: number, z: number, count = 8): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.x = x;
      p.y = y + 0.4;
      p.z = z;
      p.vx = (Math.random() - 0.5) * 9;
      p.vy = 2.0 + Math.random() * 5.0;
      p.vz = (Math.random() - 0.5) * 9;
      p.age = 0;
      p.life = 0.18 + Math.random() * 0.16;
      p.size = 0.85;
      p.r = 1.0;
      p.g = 0.74;
      p.b = 0.22;
    }
  }

  addSkidQuad(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    rightX: number,
    rightZ: number,
    halfWidth = 0.16,
  ): void {
    const base = this.skidCursor * 6 * 3;
    this.skidCursor = (this.skidCursor + 1) % MAX_SKID_SEGMENTS;
    const rx = rightX * halfWidth;
    const rz = rightZ * halfWidth;
    const yo = 0.045;

    // 4 corners
    const ax = x0 - rx, ay = y0 + yo, az = z0 - rz;
    const bx = x0 + rx, by = y0 + yo, bz = z0 + rz;
    const cx = x1 + rx, cy = y1 + yo, cz = z1 + rz;
    const dx = x1 - rx, dy = y1 + yo, dz = z1 - rz;

    const arr = this.skidPositions;
    arr[base + 0] = ax; arr[base + 1] = ay; arr[base + 2] = az;
    arr[base + 3] = bx; arr[base + 4] = by; arr[base + 5] = bz;
    arr[base + 6] = cx; arr[base + 7] = cy; arr[base + 8] = cz;

    arr[base + 9] = ax; arr[base + 10] = ay; arr[base + 11] = az;
    arr[base + 12] = cx; arr[base + 13] = cy; arr[base + 14] = cz;
    arr[base + 15] = dx; arr[base + 16] = dy; arr[base + 17] = dz;

    this.skidGeo.attributes.position.needsUpdate = true;
  }

  update(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.pPositions[i * 3 + 1] = -200;
        continue;
      }
      const k = 1 - p.age / p.life;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= p.size < 1.0 ? 11.0 * dt : -0.35 * dt; // sparks fall, smoke rises slightly

      this.pPositions[i * 3 + 0] = p.x;
      this.pPositions[i * 3 + 1] = p.y;
      this.pPositions[i * 3 + 2] = p.z;

      this.pColors[i * 3 + 0] = p.r * k;
      this.pColors[i * 3 + 1] = p.g * k;
      this.pColors[i * 3 + 2] = p.b * k;
      this.pSizes[i] = p.size * (1 + (1 - k) * 0.9);
    }

    if (anyChanged) {
      this.pGeo.attributes.position.needsUpdate = true;
      this.pGeo.attributes.color.needsUpdate = true;
    }
  }

  clear(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i].active = false;
      this.pPositions[i * 3 + 1] = -200;
    }
    for (let i = 0; i < MAX_SKID_SEGMENTS * 6; i++) {
      this.skidPositions[i * 3 + 1] = -200;
    }
    this.skidCursor = 0;
    this.skidAlphas.fill(0);
    this.pGeo.attributes.position.needsUpdate = true;
    this.skidGeo.attributes.position.needsUpdate = true;
  }

  dispose(): void {
    this.pGeo.dispose();
    this.pMat.dispose();
    this.skidGeo.dispose();
    this.skidMat.dispose();
  }
}
