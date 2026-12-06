import { Group, Mesh, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { degToRad } from 'three/src/math/MathUtils.js';

const ENVIRONMENT_URL = new URL('../../assets/environment/hut-environment.glb', import.meta.url).href;
const HUT_URL = new URL('../../assets/environment/hut.glb', import.meta.url).href;

/** Echelle, position, orientation. Les deux fichiers partagent l'origine de la scène Blender. */
const SCALE = 1.5;
const POSITION = { x: 0.0, y: 0.0, z: 0.0 };
const ROTATION_Y = degToRad(-90);

/** Cabane originale (`hut.glb`) et abords Quaternius (`hut-environment.glb`). */
export class PitchHutEnvironment {
  readonly group = new Group();

  async load(): Promise<void> {
    const loader = new GLTFLoader();
    const [environment, hut] = await Promise.all([
      loader.loadAsync(ENVIRONMENT_URL),
      loader.loadAsync(HUT_URL),
    ]);
    for (const gltf of [environment, hut]) this.group.add(place(gltf.scene));
  }

  dispose(): void {
    this.group.traverse((node) => {
      const mesh = node as Mesh;
      mesh.geometry?.dispose();
      const material = mesh.material;
      if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
      else material?.dispose();
    });
    this.group.clear();
  }
}

function place(scene: Object3D): Object3D {
  scene.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
  scene.scale.setScalar(SCALE);
  scene.rotation.y = ROTATION_Y;
  scene.position.set(POSITION.x, POSITION.y, POSITION.z);
  return scene;
}
