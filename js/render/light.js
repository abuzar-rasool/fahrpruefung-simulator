import * as THREE from 'three';

THREE.ColorManagement.enabled = true;

export const illuminanceToScene = (lux) => lux / 10000;
