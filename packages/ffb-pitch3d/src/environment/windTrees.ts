/**
 * Cartes d'arbres au loin, vers le dôme : derrière l'en-but away,
 * et sur les deux côtés du terrain. Le pied reste planté, la cime suit le vent.
 * Plus l'arbre approche du dôme, plus il est petit.
 */
import {
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from 'three';
const TREE_URLS = [
  new URL('../../assets/environment/trees/pine.svg', import.meta.url).href,
  new URL('../../assets/environment/trees/oak.svg', import.meta.url).href,
  new URL('../../assets/environment/trees/poplar.svg', import.meta.url).href,
  new URL('../../assets/environment/trees/broad.svg', import.meta.url).href,
  new URL('../../assets/environment/trees/twisted.svg', import.meta.url).href,
  new URL('../../assets/environment/trees/slender.svg', import.meta.url).href,
  new URL('../../assets/environment/trees/fir.svg', import.meta.url).href,
];

/** Largeur / hauteur du dessin, pour ne pas étirer la silhouette. */
const ASPECTS = [240 / 520, 360 / 520, 220 / 520, 460 / 480, 360 / 520, 300 / 520, 330 / 440];

/** Dôme de ciel : rayon 120. Les cartes restent à l'intérieur. */
const SKY_RADIUS = 120;
/** Premier arbre, bien après la cabane (x ≈ 20) et les touches. */
const INNER_RADIUS = 40;
const OUTER_RADIUS = SKY_RADIUS - 16;
const SIDE_CLEARANCE = 34;
const HOME_X = -12;
const TREE_COUNT = 252;
const MIN_SEPARATION = 5.2;
/** Hauteur au plus près du terrain, puis vers le dôme. */
const HEIGHT_NEAR = 8.2;
const HEIGHT_FAR = 2.3;

interface Spot {
  x: number;
  z: number;
  width: number;
  height: number;
  yaw: number;
  phase: number;
  kind: number;
}

interface WindShader {
  uniforms: { uTime?: { value: number } };
}

export class WindTrees {
  readonly group = new Group();
  private readonly meshes: InstancedMesh[] = [];
  private readonly materials: MeshBasicMaterial[] = [];
  private readonly textures: Texture[] = [];
  private readonly geometries: PlaneGeometry[] = [];

  async load(): Promise<void> {
    const loader = new TextureLoader();
    const textures = await Promise.all(TREE_URLS.map((url) => loader.loadAsync(url)));
    this.textures.push(...textures);
    for (const texture of textures) {
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 8;
    }

    const geometry = new PlaneGeometry(1, 1);
    geometry.translate(0, 0.5, 0);
    this.geometries.push(geometry);

    const spots = scatter();
    const byKind: Spot[][] = TREE_URLS.map(() => []);
    for (const spot of spots) byKind[spot.kind]?.push(spot);

    const dummy = new Object3D();
    for (let kind = 0; kind < TREE_URLS.length; kind += 1) {
      const group = byKind[kind] ?? [];
      const texture = textures[kind];
      if (!texture || group.length === 0) continue;
      const material = new MeshBasicMaterial({
        map: texture,
        alphaTest: 0.45,
        side: DoubleSide,
        depthWrite: true,
      });
      material.customProgramCacheKey = () => `wind-tree-card-v6-${kind}`;
      const compiled: WindShader[] = [];
      material.onBeforeCompile = (shader) => {
        compiled.push(shader);
        shader.uniforms.uTime = { value: 0 };
        shader.vertexShader = `
          attribute float aPhase;
          uniform float uTime;
          varying vec3 vTint;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            float a = hash(i);
            float b = hash(i + vec2(1.0, 0.0));
            float c = hash(i + vec2(0.0, 1.0));
            float d = hash(i + vec2(1.0, 1.0));
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
          }
          ${shader.vertexShader}
        `.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          vec2 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
          vTint = vec3(noise(root * 0.08), noise(root * 0.55 + vec2(8.0, 3.0)), hash(root));
          float influence = pow(clamp(uv.y, 0.0, 1.0), 1.35);
          float gust = sin(uTime * 1.15 + aPhase);
          float rustle = sin(uTime * 2.55 + aPhase * 1.6);
          transformed.x += (gust * 0.075 + rustle * 0.02) * influence;
          transformed.z += gust * 0.018 * influence;
          `,
        );
        shader.fragmentShader = `
          varying vec3 vTint;
          ${shader.fragmentShader}
        `.replace(
          '#include <color_fragment>',
          `
          #include <color_fragment>
          vec3 yellow = vec3(1.9, 1.2, 0.55);
          vec3 meadow = vec3(0.95, 1.05, 0.95);
          vec3 teal = vec3(0.55, 0.95, 2.3);
          vec3 olive = vec3(1.6, 1.0, 0.7);
          vec3 hue = mix(yellow, meadow, smoothstep(0.30, 0.46, vTint.x));
          hue = mix(hue, teal, smoothstep(0.56, 0.74, vTint.x));
          hue = mix(hue, olive, smoothstep(0.58, 0.80, vTint.y));
          hue *= mix(0.8, 1.2, vTint.z);
          float trunk = smoothstep(1.1, 1.6, diffuseColor.r / max(diffuseColor.g, 0.001));
          diffuseColor.rgb *= mix(hue, vec3(0.9, 0.75, 0.58), trunk);
          `,
        );
      };
      this.materials.push(material);

      const card = geometry.clone();
      this.geometries.push(card);
      const mesh = new InstancedMesh(card, material, group.length);
      const phases = new Float32Array(group.length);
      for (let index = 0; index < group.length; index += 1) {
        const spot = group[index];
        if (!spot) continue;
        dummy.position.set(spot.x, 0, spot.z);
        dummy.rotation.set(0, spot.yaw, 0);
        dummy.scale.set(spot.width, spot.height, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
        phases[index] = spot.phase;
      }
      mesh.instanceMatrix.needsUpdate = true;
      card.setAttribute('aPhase', new InstancedBufferAttribute(phases, 1));
      mesh.computeBoundingSphere();
      this.meshes.push(mesh);
      this.group.add(mesh);
      // Three compile le shader au premier rendu et remplit alors `compiled`.
      material.userData.compiled = compiled;
    }
  }

  tick(now: number): void {
    const time = now * 0.001;
    for (const material of this.materials) {
      const compiled = material.userData.compiled as WindShader[] | undefined;
      if (!compiled) continue;
      for (const shader of compiled) {
        if (shader.uniforms.uTime) shader.uniforms.uTime.value = time;
      }
    }
  }

  dispose(): void {
    for (const mesh of this.meshes) mesh.removeFromParent();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    for (const texture of this.textures) texture.dispose();
    this.meshes.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.geometries.length = 0;
    this.group.clear();
  }
}

/**
 * Nuage dispersé : en-but away et deux côtés, jamais devant la caméra côté home.
 * La taille baisse quand le rayon se rapproche du dôme.
 */
function scatter(): Spot[] {
  const rand = mulberry32(20261205);
  const spots: Spot[] = [];
  for (let attempt = 0; attempt < TREE_COUNT * 80 && spots.length < TREE_COUNT; attempt += 1) {
    const radius = INNER_RADIUS + rand() * (OUTER_RADIUS - INNER_RADIUS);
    const angle = rand() * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (!inForest(x, z)) continue;
    if (spots.some((spot) => (spot.x - x) ** 2 + (spot.z - z) ** 2 < MIN_SEPARATION ** 2)) continue;
    const along = (radius - INNER_RADIUS) / (OUTER_RADIUS - INNER_RADIUS);
    const height = (HEIGHT_NEAR + (HEIGHT_FAR - HEIGHT_NEAR) * along) * (0.86 + rand() * 0.28);
    const kind = Math.floor(rand() * TREE_URLS.length);
    const aspect = ASPECTS[kind] ?? 0.6;
    spots.push({
      x,
      z,
      height,
      width: height * aspect * (0.92 + rand() * 0.16),
      yaw: Math.atan2(-x, -z),
      phase: rand() * Math.PI * 2,
      kind,
    });
  }
  return spots;
}

/** Away au-delà de la cabane, ou bien un côté, loin de la touche. Pas l'en-but home. */
function inForest(x: number, z: number): boolean {
  const radius = Math.hypot(x, z);
  if (radius < INNER_RADIUS || radius > OUTER_RADIUS) return false;
  if (x < HOME_X) return false;
  return x >= INNER_RADIUS - 4 || Math.abs(z) >= SIDE_CLEARANCE;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
