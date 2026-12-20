import RAPIER from '@dimforge/rapier3d-compat';
import type { CarSpec } from '../game/carRoster';
import type { OpenInputState } from '../game/openPhysics';
import type { OpenWorldMap } from '../world/openWorldMap';

export interface RapierVehicleTransform {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  grounded: boolean;
}

/**
 * Decoupled Rapier3D WASM physics simulation attaching separate physics colliders
 * (static terrain/road trimesh + city structure cuboids + dynamic vehicle chassis +
 * kinematic traffic/rival bodies) independently from the visual .glb meshes.
 */
export class RapierPhysicsWorld {
  readonly world: RAPIER.World;
  readonly playerBody: RAPIER.RigidBody;
  readonly playerCollider: RAPIER.Collider;
  private trafficBodies = new Map<string, RAPIER.RigidBody>();
  private rivalBodies = new Map<string, RAPIER.RigidBody>();
  private staticColliderCount = 0;

  private constructor(world: RAPIER.World, playerBody: RAPIER.RigidBody, playerCollider: RAPIER.Collider) {
    this.world = world;
    this.playerBody = playerBody;
    this.playerCollider = playerCollider;
  }

  static async create(
    map: OpenWorldMap,
    spawn: { x: number; y: number; z: number; yaw: number },
    terrainMeshGeo: { vertices: Float32Array; indices: Uint32Array },
    cityColliderBoxes: { x: number; y: number; z: number; hx: number; hy: number; hz: number }[],
  ): Promise<RapierPhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -14.0, z: 0 });

    // Dynamic player vehicle chassis rigid body (separate cuboid collider from car.glb)
    const qHalf = spawn.yaw * 0.5;
    const playerDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawn.x, spawn.y + 0.58, spawn.z)
      .setRotation({ x: 0, y: Math.sin(qHalf), z: 0, w: Math.cos(qHalf) })
      .setLinearDamping(0.42)
      .setAngularDamping(3.8)
      .enabledRotations(false, true, false) // keep car upright; visual pitch/roll driven by suspension
      .setCanSleep(false);

    const playerBody = world.createRigidBody(playerDesc);
    const playerCollider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.96, 0.44, 2.22)
        .setFriction(0.08)
        .setRestitution(0.18)
        .setDensity(1.4),
      playerBody,
    );

    const instance = new RapierPhysicsWorld(world, playerBody, playerCollider);

    // Static trimesh collider for sculpted open-world terrain & roads
    if (terrainMeshGeo.vertices.length >= 9 && terrainMeshGeo.indices.length >= 3) {
      const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      world.createCollider(
        RAPIER.ColliderDesc.trimesh(terrainMeshGeo.vertices, terrainMeshGeo.indices)
          .setFriction(0.32)
          .setRestitution(0.05),
        groundBody,
      );
      instance.staticColliderCount += 1;
    }

    // Separate cuboid colliders around /models/env.glb buildings & landmarks
    for (const box of cityColliderBoxes) {
      const b = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(box.x, box.y, box.z),
      );
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(box.hx, box.hy, box.hz).setRestitution(0.25),
        b,
      );
      instance.staticColliderCount += 1;
    }

    // World outer safety perimeter walls (invisible bounds well past coast)
    const maxW = map.worldBounds.maxX + 25;
    const minW = map.worldBounds.minX - 25;
    const wallSpecs: [number, number, number, number][] = [
      [0, maxW, maxW, 2],
      [0, minW, maxW, 2],
      [maxW, 0, 2, maxW],
      [minW, 0, 2, maxW],
    ];
    for (const [wx, wz, hx, hz] of wallSpecs) {
      const wb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(wx, 18, wz));
      world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 30, hz).setRestitution(0.2), wb);
      instance.staticColliderCount += 1;
    }

    return instance;
  }

  registerKinematicVehicle(id: string, kind: 'traffic' | 'rival', x: number, y: number, z: number, yaw: number): void {
    const map = kind === 'traffic' ? this.trafficBodies : this.rivalBodies;
    if (map.has(id)) return;
    const qHalf = yaw * 0.5;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(x, y + 0.56, z)
        .setRotation({ x: 0, y: Math.sin(qHalf), z: 0, w: Math.cos(qHalf) }),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.95, 0.48, 2.2).setRestitution(0.22),
      body,
    );
    map.set(id, body);
  }

  updateKinematicVehicle(id: string, kind: 'traffic' | 'rival', x: number, y: number, z: number, yaw: number): void {
    const body = (kind === 'traffic' ? this.trafficBodies : this.rivalBodies).get(id);
    if (!body) return;
    const qHalf = yaw * 0.5;
    body.setNextKinematicTranslation({ x, y: y + 0.56, z });
    body.setNextKinematicRotation({ x: 0, y: Math.sin(qHalf), z: 0, w: Math.cos(qHalf) });
  }

  clearRivals(): void {
    for (const body of this.rivalBodies.values()) {
      this.world.removeRigidBody(body);
    }
    this.rivalBodies.clear();
  }

  teleportPlayer(x: number, y: number, z: number, yaw: number): void {
    const qHalf = yaw * 0.5;
    this.playerBody.setTranslation({ x, y: y + 0.62, z }, true);
    this.playerBody.setRotation({ x: 0, y: Math.sin(qHalf), z: 0, w: Math.cos(qHalf) }, true);
    this.playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.playerBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  step(dt: number, input: OpenInputState, spec: CarSpec, roadHeightY: number): RapierVehicleTransform {
    const rot = this.playerBody.rotation();
    const yaw = 2 * Math.atan2(rot.y, rot.w);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);

    const lv = this.playerBody.linvel();
    const fwdSpeed = lv.x * fx + lv.z * fz;
    const latSpeed = lv.x * rx + lv.z * rz;

    // Arcade-tuned tire forces feeding directly into Rapier dynamic chassis
    const maxSpeed = spec.topSpeedKmh / 3.6;
    const accel = spec.accelForce * (input.boost ? 1.55 : 1.0);
    let driveForce = 0;
    if (input.throttle && fwdSpeed < maxSpeed) driveForce += accel;
    if (input.brake) driveForce -= fwdSpeed > 1.5 ? accel * 1.4 : accel * 0.65;

    const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const steerScale = Math.min(1, Math.abs(fwdSpeed) / 10);
    const dirSign = fwdSpeed >= -0.4 ? 1 : -1;
    const driftFactor = input.drift ? spec.driftSlip : 1.0;

    // Lateral tire grip (reduced during drift for controlled tail-out slides!)
    const gripStrength = input.drift ? spec.grip * 0.28 : spec.grip;
    const dampLat = -latSpeed * gripStrength;

    const dvx = (fx * driveForce + rx * dampLat) * dt;
    const dvz = (fz * driveForce + rz * dampLat) * dt;

    this.playerBody.setLinvel({ x: lv.x + dvx, y: lv.y, z: lv.z + dvz }, true);
    this.playerBody.setAngvel(
      { x: 0, y: steerInput * 2.15 * steerScale * dirSign * driftFactor, z: 0 },
      true,
    );

    this.world.timestep = Math.min(0.05, Math.max(0.004, dt));
    this.world.step();

    // Keep chassis cleanly seated above sculpted roadbed even on high-speed slopes
    const pos = this.playerBody.translation();
    const minY = roadHeightY + 0.44;
    let grounded = false;
    if (pos.y <= minY) {
      this.playerBody.setTranslation({ x: pos.x, y: minY, z: pos.z }, true);
      const v2 = this.playerBody.linvel();
      if (v2.y < 0) this.playerBody.setLinvel({ x: v2.x, y: 0, z: v2.z }, true);
      grounded = true;
    }

    const finalPos = this.playerBody.translation();
    const finalRot = this.playerBody.rotation();
    const finalVel = this.playerBody.linvel();
    const finalYaw = 2 * Math.atan2(finalRot.y, finalRot.w);
    return {
      x: finalPos.x,
      y: finalPos.y - 0.44,
      z: finalPos.z,
      yaw: finalYaw,
      vx: finalVel.x,
      vy: finalVel.y,
      vz: finalVel.z,
      speed: finalVel.x * Math.sin(finalYaw) + finalVel.z * Math.cos(finalYaw),
      grounded,
    };
  }

  getColliderCount(): number {
    return this.staticColliderCount + this.trafficBodies.size + this.rivalBodies.size + 1;
  }

  dispose(): void {
    this.world.free();
  }
}
