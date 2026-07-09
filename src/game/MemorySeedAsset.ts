import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MEMORY_SEED_URL = `${import.meta.env.BASE_URL}assets/models/memory-seed/memory-seed.glb`;

export async function loadMemorySeedAsset(): Promise<THREE.Group> {
  try {
    const gltf = await new GLTFLoader().loadAsync(MEMORY_SEED_URL);
    const wrapper = normalizeAsset(gltf.scene, 0.86);
    wrapper.name = 'generatedMemorySeed';
    wrapper.userData.generatedAsset = true;
    wrapper.userData.source = MEMORY_SEED_URL;
    return wrapper;
  } catch {
    const fallback = createFallbackMemorySeed();
    fallback.userData.assetFallback = true;
    return fallback;
  }
}

function normalizeAsset(scene: THREE.Object3D, targetSize: number): THREE.Group {
  scene.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(scene);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const largest = Math.max(size.x, size.y, size.z, 0.0001);
  const wrapper = new THREE.Group();
  const scaled = new THREE.Group();
  scene.position.sub(center);
  scaled.scale.setScalar(targetSize / largest);
  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.castShadow = true;
    child.receiveShadow = false;
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach((material) => {
      if (material instanceof THREE.MeshStandardMaterial) {
        material.envMapIntensity = 0.7;
        material.roughness = Math.max(0.22, material.roughness);
      }
    });
  });
  scaled.add(scene);
  wrapper.add(scaled);
  return wrapper;
}

function createFallbackMemorySeed(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'proceduralMemorySeedFallback';
  const shellMaterial = new THREE.MeshPhysicalMaterial({
    color: '#fff8ff',
    roughness: 0.24,
    clearcoat: 0.8,
    clearcoatRoughness: 0.18,
  });
  const heartMaterial = new THREE.MeshPhysicalMaterial({
    color: '#aef8ef',
    roughness: 0.12,
    transmission: 0.22,
    emissive: '#8fe9ff',
    emissiveIntensity: 0.28,
  });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.36, 24, 18), shellMaterial);
  shell.scale.set(0.86, 1.12, 0.82);
  shell.castShadow = true;
  const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 2), heartMaterial);
  heart.position.z = 0.31;
  heart.scale.set(1, 1.15, 0.52);
  root.add(shell, heart);
  return root;
}
