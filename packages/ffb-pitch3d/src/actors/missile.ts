import {
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Scene,
} from 'three';
import { throwArcHeight } from './figurines';

const MOVE_SPEED = 6;
const GROUND_Y = 0.28;

export type MissileKind = 'rock' | 'keg';

/** Pierre ou tonneau : un projectile qui n'est pas le ballon, lancé puis retiré. */
export class PitchMissile {
  private readonly group = new Group();
  private readonly rock: Mesh;
  private readonly keg: Mesh;
  private readonly geometries: { dispose(): void }[] = [];
  private readonly materials: { dispose(): void }[] = [];
  private lob: { startX: number; startZ: number; height: number; releaseY: number } | null = null;
  private targetX = 0;
  private targetZ = 0;
  private lastTick = 0;

  constructor(scene: Scene) {
    const rockMaterial = new MeshStandardMaterial({ color: 0x7a736b, roughness: 0.82, metalness: 0.04 });
    const kegMaterial = new MeshStandardMaterial({ color: 0x8a5a28, roughness: 0.7, metalness: 0.06 });
    this.materials.push(rockMaterial, kegMaterial);
    const rockGeometry = new DodecahedronGeometry(0.28, 0);
    const kegGeometry = new CylinderGeometry(0.22, 0.24, 0.42, 8);
    this.geometries.push(rockGeometry, kegGeometry);
    this.rock = new Mesh(rockGeometry, rockMaterial);
    this.keg = new Mesh(kegGeometry, kegMaterial);
    this.rock.castShadow = true;
    this.keg.castShadow = true;
    this.keg.rotation.z = Math.PI / 2;
    this.group.add(this.rock, this.keg);
    this.group.visible = false;
    scene.add(this.group);
  }

  /** La parabole part de `from` et le projectile disparaît en touchant `to`. */
  throw(kind: MissileKind, toX: number, toZ: number, fromX: number, fromZ: number): void {
    this.rock.visible = kind === 'rock';
    this.keg.visible = kind === 'keg';
    this.group.visible = true;
    this.group.position.set(fromX, GROUND_Y, fromZ);
    const distance = Math.hypot(toX - fromX, toZ - fromZ);
    if (distance < 0.2) {
      this.group.visible = false;
      this.lob = null;
      return;
    }
    this.lob = {
      startX: fromX,
      startZ: fromZ,
      height: throwArcHeight(distance) * (kind === 'rock' ? 1.15 : 1),
      releaseY: GROUND_Y,
    };
    this.targetX = toX;
    this.targetZ = toZ;
    this.lastTick = 0;
  }

  tick(now: number): void {
    if (!this.group.visible || !this.lob) return;
    const dt = this.lastTick ? Math.min(0.05, (now - this.lastTick) / 1000) : 0;
    this.lastTick = now;
    const lob = this.lob;
    const dx = this.targetX - this.group.position.x;
    const dz = this.targetZ - this.group.position.z;
    const distance = Math.hypot(dx, dz);
    const step = MOVE_SPEED * dt;
    if (distance <= step || distance < 0.0001) {
      this.group.visible = false;
      this.lob = null;
      return;
    }
    this.group.position.x += (dx / distance) * step;
    this.group.position.z += (dz / distance) * step;
    const total = Math.hypot(this.targetX - lob.startX, this.targetZ - lob.startZ);
    const traveled = Math.hypot(this.group.position.x - lob.startX, this.group.position.z - lob.startZ);
    const t = total <= 0.0001 ? 1 : Math.min(1, traveled / total);
    this.group.position.y = lob.releaseY + 4 * lob.height * t * (1 - t);
    this.group.rotation.x += dt * 8;
    this.group.rotation.z += dt * 5;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
  }
}
