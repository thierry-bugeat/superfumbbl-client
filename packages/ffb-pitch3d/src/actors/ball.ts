import type { GameJson } from '@fumbbl40k/ffb-protocol';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Points,
  PointsMaterial,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
} from 'three';
import { squareToWorld } from '../coords';
import { throwArcHeight, type Figurines } from './figurines';

const BALL_URL = new URL('../../assets/textures/ball.jpg', import.meta.url).href;
const MOVE_SPEED = 6;
/** Le ballon reste posé entre deux rebonds de dispersion. */
const HOP_HOLD_MS = 180;
const BASE_STANDING = 0x01;
const BASE_MOVING = 0x02;
const BEAM_HEIGHT = 3.2;
/** Au-dessus du socle, assez haut pour dépasser le numéro. */
const CARRIED_Y = 0.5;

const PROFILE = [
  new Vector2(0, -0.21),
  new Vector2(0.035, -0.19),
  new Vector2(0.065, -0.15),
  new Vector2(0.085, -0.1),
  new Vector2(0.098, -0.05),
  new Vector2(0.105, 0),
  new Vector2(0.098, 0.05),
  new Vector2(0.085, 0.1),
  new Vector2(0.065, 0.15),
  new Vector2(0.035, 0.19),
  new Vector2(0, 0.21),
];

/** Ballon ovale, rebond au sol et faisceau, comme dans SpikeBowl. */
export class PitchBall {
  private readonly group = new Group();
  private mesh: Mesh | null = null;
  private beam: Group | null = null;
  private glow: Mesh | null = null;
  private particles: Points | null = null;
  private beamMaterial: MeshBasicMaterial | null = null;
  private beamTexture: CanvasTexture | null = null;
  private readonly geometries: { dispose(): void }[] = [];
  private readonly materials: { dispose(): void }[] = [];
  private readonly textures: { dispose(): void }[] = [];
  private targetX = 0;
  private targetZ = 0;
  private carrierId: string | null = null;
  /** Porteur lancé : on ignore la case du modèle tant qu'elle n'a pas rejoint l'arrivée. */
  private followId: string | null = null;
  /**
   * Passe en l'air. L'origine reste celle du lâcher : le modèle peut poser le ballon
   * à l'arrivée, ou le faire réceptionner, avant que la parabole soit finie.
   */
  private lob: { startX: number; startZ: number; height: number; releaseY: number } | null = null;
  /** Rebonds qui partent quand le lob se pose. Le premier est la prochaine case. */
  private afterLob: { x: number; z: number }[] | null = null;
  /** Dispersion : une case, un temps d'arrêt, la case suivante. */
  private hops: { x: number; z: number }[] = [];
  private hopping = false;
  private hopArmed = false;
  private hopHoldUntil = 0;
  /** Case du modèle à appliquer une fois le lob posé. */
  private settledX = 0;
  private settledZ = 0;
  private settledOnPitch = true;
  private pendingCarrierId: string | null = null;
  private placed = false;
  private airborne = false;
  private flightDistance = 0;
  private lastTick = 0;
  /** Mêmes vitesses que SpikeBowl (ajoutées à chaque image), en radians par seconde. */
  private readonly spinX = MathUtils.randFloat(0.004, 0.008) * 60;
  private readonly spinY = MathUtils.randFloat(0.006, 0.012) * 60;
  private readonly spinZ = MathUtils.randFloat(0.003, 0.007) * 60;

  constructor(scene: Scene) {
    scene.add(this.group);
    this.group.visible = false;
  }

  async load(): Promise<void> {
    const texture = await new TextureLoader().loadAsync(BALL_URL);
    texture.colorSpace = SRGBColorSpace;
    this.textures.push(texture);
    const geometry = new LatheGeometry(PROFILE, 20);
    this.geometries.push(geometry);
    const material = new MeshStandardMaterial({ map: texture, roughness: 0.7, metalness: 0.05 });
    this.materials.push(material);
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const maxTilt = MathUtils.degToRad(25);
    mesh.rotation.set(
      MathUtils.randFloatSpread(maxTilt * 2),
      Math.random() * Math.PI * 2,
      Math.PI / 2 + MathUtils.randFloatSpread(maxTilt * 2),
    );
    this.mesh = mesh;
    this.group.add(mesh);
    this.buildBeam();
  }

  /** Affiche le ballon sur sa case, ou le colle au porteur debout. `cut` : un saut, le lob en cours n'a plus cours. */
  sync(game: GameJson, cut = false): void {
    if (cut) this.clearFlight();
    const field = game.fieldModel;
    const coordinate = field?.ballCoordinate;
    const onPitch = !!coordinate && coordinate[0] >= 0 && coordinate[0] <= 25 && coordinate[1] >= 0 && coordinate[1] <= 14;
    if (this.lob || this.hopping) {
      this.group.visible = true;
      this.placed = true;
      if (!onPitch || !coordinate) {
        this.settledOnPitch = false;
        this.pendingCarrierId = null;
        return;
      }
      const world = squareToWorld(coordinate[0], coordinate[1]);
      this.settledX = world.x;
      this.settledZ = world.z;
      this.settledOnPitch = true;
      this.pendingCarrierId = carrierOnSquare(game, coordinate[0], coordinate[1]);
      return;
    }
    if (!onPitch || !coordinate) {
      this.followId = null;
      this.group.visible = false;
      this.placed = false;
      this.carrierId = null;
      return;
    }
    const world = squareToWorld(coordinate[0], coordinate[1]);
    if (this.followId && Math.hypot(world.x - this.targetX, world.z - this.targetZ) >= 0.2) {
      this.group.visible = true;
      this.placed = true;
      return;
    }
    this.followId = null;
    const carrier = carrierOnSquare(game, coordinate[0], coordinate[1]);
    const hop = Math.hypot(world.x - this.targetX, world.z - this.targetZ);
    this.targetX = world.x;
    this.targetZ = world.z;
    this.carrierId = carrier;
    this.airborne = !carrier && (field?.ballMoving === true || hop > 1.6);
    this.flightDistance = this.airborne ? Math.max(hop, 0.001) : 0;
    if (!this.placed) {
      this.group.position.set(world.x, carrier ? CARRIED_Y : 0.22, world.z);
      this.placed = true;
    }
    this.group.visible = true;
  }

  /** Position déjà interpolée, pour que la caméra suive le ballon et non sa case. */
  spot(): { x: number; z: number } | null {
    if (!this.group.visible) return null;
    return { x: this.group.position.x, z: this.group.position.z };
  }

  /**
   * Le ballon part avec le joueur lancé et vise la même arrivée, même si le modèle
   * ne déplace la balle qu'à la commande suivante.
   */
  followThrow(figurines: Figurines, id: string): void {
    const flight = figurines.flightOf(id);
    if (!flight) return;
    const atDeparture = Math.hypot(this.group.position.x - flight.startX, this.group.position.z - flight.startZ) < 0.75;
    const onPlayer = Math.hypot(this.group.position.x - flight.x, this.group.position.z - flight.z) < 0.75;
    if (!atDeparture && !onPlayer && this.followId !== id) return;
    this.lob = null;
    this.followId = id;
    this.targetX = flight.targetX;
    this.targetZ = flight.targetZ;
    this.airborne = false;
    this.group.visible = true;
    this.placed = true;
  }

  /**
   * Passe, punt ou coup d'envoi : la parabole part tout de suite vers la case annoncée.
   * Un second ordre pendant le vol allonge la courbe sans changer l'origine.
   * Si le modèle a déjà posé le ballon à l'arrivée, on repart de la case de lâcher.
   * `loft` hausse l'arc (le punt, le coup d'envoi). `follow` rebondit ensuite, case par case.
   */
  throwTo(
    toX: number,
    toZ: number,
    fromX: number,
    fromZ: number,
    loft = 1,
    follow?: readonly { x: number; z: number }[],
  ): void {
    this.group.visible = true;
    this.placed = true;
    this.followId = null;
    this.carrierId = null;
    this.airborne = false;
    this.hopping = false;
    this.hops = [];
    this.hopArmed = false;
    this.afterLob = follow && follow.length > 0 ? [...follow] : null;
    if (this.lob) {
      const distance = Math.hypot(toX - this.lob.startX, toZ - this.lob.startZ);
      if (distance < 0.2) return;
      this.lob.height = throwArcHeight(distance) * loft;
      this.targetX = toX;
      this.targetZ = toZ;
      this.settledX = toX;
      this.settledZ = toZ;
      this.settledOnPitch = true;
      return;
    }
    let startX = this.group.position.x;
    let startZ = this.group.position.z;
    const nearStart = Math.hypot(startX - fromX, startZ - fromZ) < 0.75;
    if (!nearStart) {
      startX = fromX;
      startZ = fromZ;
      this.group.position.set(fromX, 0.22, fromZ);
    }
    const distance = Math.hypot(toX - startX, toZ - startZ);
    if (distance < 0.2) {
      const follow = this.afterLob;
      this.afterLob = null;
      if (follow && follow.length > 0) this.beginHops(follow);
      return;
    }
    this.lob = {
      startX,
      startZ,
      height: throwArcHeight(distance) * loft,
      releaseY: this.group.position.y,
    };
    this.targetX = toX;
    this.targetZ = toZ;
    this.settledX = toX;
    this.settledZ = toZ;
    this.settledOnPitch = true;
    this.pendingCarrierId = null;
    this.showLooseMarker(false);
  }

  /**
   * Dispersion ou remise en jeu : un rebond par case, avec un temps d'arrêt.
   * `points` commence par la case où le ballon est, puis chaque case visitée.
   * Si une parabole est déjà en l'air, les rebonds partent à l'atterrissage.
   */
  bounceAlong(points: readonly { x: number; z: number }[]): void {
    if (points.length < 2) return;
    if (this.lob) {
      this.afterLob = points.slice(1);
      const last = points[points.length - 1];
      if (last) {
        this.settledX = last.x;
        this.settledZ = last.z;
        this.settledOnPitch = true;
      }
      return;
    }
    const start = points[0];
    if (!start) return;
    this.group.visible = true;
    this.placed = true;
    this.followId = null;
    this.pendingCarrierId = this.carrierId ?? this.pendingCarrierId;
    this.carrierId = null;
    this.group.position.set(start.x, 0.22, start.z);
    this.beginHops(points.slice(1));
  }

  /** Le coup d'envoi n'a pas encore été botté : le modèle a déjà la case d'arrivée. */
  holdOff(atX: number | null, atZ: number | null): void {
    this.clearFlight();
    this.carrierId = null;
    this.airborne = false;
    if (atX === null || atZ === null) {
      this.group.visible = false;
      this.placed = false;
      return;
    }
    this.group.visible = true;
    this.placed = true;
    this.group.position.set(atX, 0.22, atZ);
    this.targetX = atX;
    this.targetZ = atZ;
  }

  tick(now: number, figurines: Figurines | null): void {
    if (!this.group.visible) return;
    const dt = this.lastTick ? Math.min(0.05, (now - this.lastTick) / 1000) : 0;
    this.lastTick = now;
    if (this.lob) {
      this.stepLob(dt, figurines);
    } else {
      this.stepGround(dt, figurines, now);
    }
    if (this.mesh) {
      this.mesh.rotation.x += this.spinX * dt;
      this.mesh.rotation.y += this.spinY * dt;
      this.mesh.rotation.z += this.spinZ * dt;
    }
    this.pulseBeam(now);
  }

  private stepLob(dt: number, figurines: Figurines | null): void {
    const lob = this.lob;
    if (!lob) return;
    this.showLooseMarker(false);
    const dx = this.targetX - this.group.position.x;
    const dz = this.targetZ - this.group.position.z;
    const distance = Math.hypot(dx, dz);
    const step = MOVE_SPEED * dt;
    if (distance <= step || distance < 0.0001) {
      this.group.position.x = this.targetX;
      this.group.position.z = this.targetZ;
      this.landLob(figurines);
      return;
    }
    this.group.position.x += (dx / distance) * step;
    this.group.position.z += (dz / distance) * step;
    const total = Math.hypot(this.targetX - lob.startX, this.targetZ - lob.startZ);
    const traveled = Math.hypot(this.group.position.x - lob.startX, this.group.position.z - lob.startZ);
    const t = total <= 0.0001 ? 1 : Math.min(1, traveled / total);
    const arc = 4 * lob.height * t * (1 - t);
    this.group.position.y = lob.releaseY + (0.22 - lob.releaseY) * t + arc;
  }

  /** Le lob est fini : dans les mains s'il y a réception, sinon la case où le modèle l'a laissé. */
  private landLob(figurines: Figurines | null): void {
    const landingX = this.targetX;
    const landingZ = this.targetZ;
    const follow = this.afterLob;
    this.lob = null;
    this.afterLob = null;
    this.showLooseMarker(true);
    if (follow && follow.length > 0) {
      this.carrierId = null;
      this.beginHops(follow);
      return;
    }
    const carrier = this.pendingCarrierId ? figurines?.where(this.pendingCarrierId) : null;
    if (carrier && Math.hypot(carrier.x - landingX, carrier.z - landingZ) < 0.75) {
      this.carrierId = this.pendingCarrierId;
      this.airborne = false;
      this.group.position.set(carrier.x, carrier.y + CARRIED_Y, carrier.z);
      return;
    }
    this.carrierId = null;
    if (!this.settledOnPitch) {
      this.group.visible = false;
      this.placed = false;
      this.group.position.y = 0.22;
      return;
    }
    const hop = Math.hypot(this.settledX - landingX, this.settledZ - landingZ);
    this.targetX = this.settledX;
    this.targetZ = this.settledZ;
    this.airborne = hop > 1.6;
    this.flightDistance = this.airborne ? Math.max(hop, 0.001) : 0;
    if (!this.airborne) this.group.position.y = 0.22;
  }

  private stepGround(dt: number, figurines: Figurines | null, now: number): void {
    this.showLooseMarker(true);
    if (this.hopping) this.armHop(now);
    const ride = this.followId ? figurines?.where(this.followId) : null;
    if (this.followId && ride) {
      this.group.position.set(ride.x, ride.y + CARRIED_Y, ride.z);
      this.airborne = false;
      if (!ride.flying) this.followId = null;
    } else {
      const carrier = this.carrierId ? figurines?.where(this.carrierId) : null;
      if (carrier) {
        this.group.position.set(carrier.x, carrier.y + CARRIED_Y, carrier.z);
        this.airborne = false;
      } else {
        const dx = this.targetX - this.group.position.x;
        const dz = this.targetZ - this.group.position.z;
        const distance = Math.hypot(dx, dz);
        const step = MOVE_SPEED * dt;
        if (distance <= step || distance < 0.0001) {
          this.group.position.x = this.targetX;
          this.group.position.z = this.targetZ;
          if (this.hopping && this.hopArmed) {
            this.landHop(now, figurines);
            return;
          }
          this.airborne = false;
        } else {
          this.group.position.x += (dx / distance) * step;
          this.group.position.z += (dz / distance) * step;
        }
        const along = this.airborne ? 1 - Math.min(1, distance / this.flightDistance) : 1;
        const lift = this.hopping
          ? Math.max(0.72, Math.min(1.4, this.flightDistance * 0.55))
          : Math.min(2.4, this.flightDistance * 0.35);
        const arc = this.airborne ? Math.sin(along * Math.PI) * lift : 0;
        const bounce = ((Math.sin(now * 0.0022) + 1) / 2) * 0.08;
        this.group.position.y = 0.22 + bounce + arc;
      }
    }
  }

  private clearFlight(): void {
    this.lob = null;
    this.afterLob = null;
    this.hops = [];
    this.hopping = false;
    this.hopArmed = false;
    this.hopHoldUntil = 0;
  }

  private beginHops(points: readonly { x: number; z: number }[]): void {
    const hops = [...points];
    while (hops.length > 0) {
      const next = hops[0];
      if (!next || Math.hypot(next.x - this.group.position.x, next.z - this.group.position.z) >= 0.2) break;
      hops.shift();
    }
    this.hops = hops;
    this.hopping = hops.length > 0;
    this.hopArmed = false;
    this.hopHoldUntil = 0;
    this.airborne = false;
    this.group.position.y = 0.22;
  }

  /** Le temps d'arrêt est fini : le prochain rebond vise la case en tête de file. */
  private armHop(now: number): void {
    if (this.hopArmed || now < this.hopHoldUntil) return;
    const next = this.hops[0];
    if (!next) {
      this.hopping = false;
      return;
    }
    this.targetX = next.x;
    this.targetZ = next.z;
    this.flightDistance = Math.max(Math.hypot(next.x - this.group.position.x, next.z - this.group.position.z), 0.001);
    this.airborne = true;
    this.hopArmed = true;
  }

  private landHop(now: number, figurines: Figurines | null): void {
    this.hops.shift();
    this.hopArmed = false;
    this.airborne = false;
    this.group.position.y = 0.22;
    if (this.hops.length > 0) {
      this.hopHoldUntil = now + HOP_HOLD_MS;
      return;
    }
    this.hopping = false;
    const carrier = this.pendingCarrierId ? figurines?.where(this.pendingCarrierId) : null;
    if (carrier && Math.hypot(carrier.x - this.group.position.x, carrier.z - this.group.position.z) < 0.75) {
      this.carrierId = this.pendingCarrierId;
      return;
    }
    if (!this.settledOnPitch) {
      this.group.visible = false;
      this.placed = false;
    }
  }

  /** Le faisceau monte avec le ballon. En l'air, seule la tache reste au sol, sous la parabole. */
  private showLooseMarker(onGround: boolean): void {
    if (this.beam) this.beam.visible = onGround;
    if (this.particles) this.particles.visible = onGround;
    if (this.glow) this.glow.visible = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    for (const texture of this.textures) texture.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
  }

  private buildBeam(): void {
    const beamTexture = radialTexture([
      [0, 'rgba(120,180,255,1)'],
      [0.2, 'rgba(80,140,255,0.8)'],
      [0.5, 'rgba(30,80,255,0.4)'],
      [1, 'rgba(0,0,0,0)'],
    ]);
    beamTexture.wrapS = RepeatWrapping;
    beamTexture.wrapT = RepeatWrapping;
    this.beamTexture = beamTexture;
    this.textures.push(beamTexture);
    const alpha = verticalFade();
    this.textures.push(alpha);
    const material = new MeshBasicMaterial({
      map: beamTexture,
      alphaMap: alpha,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      color: 0x66aaff,
      opacity: 0.4,
    });
    this.materials.push(material);
    this.beamMaterial = material;
    const beam = new Group();
    const plane = new PlaneGeometry(0.9, BEAM_HEIGHT);
    this.geometries.push(plane);
    const front = new Mesh(plane, material);
    const side = new Mesh(plane, material);
    side.rotation.y = Math.PI / 2;
    beam.add(front, side);
    beam.position.y = BEAM_HEIGHT / 2;
    this.beam = beam;
    this.group.add(beam);

    const glowTexture = radialTexture([
      [0, 'rgba(180,220,255,0.95)'],
      [0.2, 'rgba(120,180,255,0.65)'],
      [0.5, 'rgba(70,120,255,0.3)'],
      [1, 'rgba(0,0,0,0)'],
    ]);
    this.textures.push(glowTexture);
    const glowMaterial = new MeshBasicMaterial({
      map: glowTexture,
      color: 0x66aaff,
      transparent: true,
      opacity: 0.8,
      blending: AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    this.materials.push(glowMaterial);
    const glow = new Mesh(new CircleGeometry(1.2, 36), glowMaterial);
    this.geometries.push(glow.geometry);
    glow.rotation.x = -Math.PI / 2;
    glow.renderOrder = 2;
    this.glow = glow;
    this.group.add(glow);

    const count = 10;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 0.8;
      positions[i * 3 + 1] = Math.random() * BEAM_HEIGHT;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    this.geometries.push(geometry);
    const pointsMaterial = new PointsMaterial({
      color: 0x88ccff,
      size: 0.08,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.materials.push(pointsMaterial);
    this.particles = new Points(geometry, pointsMaterial);
    this.group.add(this.particles);
  }

  private pulseBeam(now: number): void {
    const wave = Math.sin(now * 0.003);
    if (this.beam) this.beam.scale.set(1 + wave * 0.12, 1, 1 + Math.cos(now * 0.004) * 0.12);
    if (this.beamTexture) this.beamTexture.offset.y = -now * 0.0004;
    if (this.beamMaterial) this.beamMaterial.opacity = 0.32 + (wave + 1) * 0.08;
    if (this.glow) {
      const scale = 1 + Math.sin(now * 0.002) * 0.04;
      this.glow.scale.set(scale, scale, 1);
      this.glow.position.y = 0.04 - this.group.position.y;
    }
    const attribute = this.particles?.geometry.getAttribute('position');
    const positions = attribute?.array as Float32Array | undefined;
    if (!positions) return;
    for (let i = 1; i < positions.length; i += 3) {
      const y = (positions[i] ?? 0) + 0.02;
      positions[i] = y > BEAM_HEIGHT ? 0 : y;
    }
    if (attribute) attribute.needsUpdate = true;
  }
}

function carrierOnSquare(game: GameJson, x: number, y: number): string | null {
  const field = game.fieldModel;
  if (!field?.ballInPlay || field.ballMoving) return null;
  for (const data of field.playerDataArray ?? []) {
    const coordinate = data.playerCoordinate;
    if (!coordinate || coordinate[0] !== x || coordinate[1] !== y) continue;
    const base = Number(data.playerState) & 0xff;
    if (base === BASE_STANDING || base === BASE_MOVING) return String(data.playerId);
  }
  return null;
}

function radialTexture(stops: [number, string][]): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (context) {
    const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [offset, color] of stops) gradient.addColorStop(offset, color);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
  }
  return new CanvasTexture(canvas);
}

function verticalFade(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (context) {
    const gradient = context.createLinearGradient(0, 256, 0, 0);
    gradient.addColorStop(0, 'rgb(255,255,255)');
    gradient.addColorStop(0.5, 'rgb(255,255,255)');
    gradient.addColorStop(1, 'rgb(0,0,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 8, 256);
  }
  const texture = new CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}
