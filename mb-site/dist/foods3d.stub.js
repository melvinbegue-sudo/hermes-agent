// Stand-in for foods3d.js (same API) so site.js runs before the real models land.
export const FOOD_TYPES = ['brocoli', 'tomate', 'avocat', 'oeuf', 'myrtille', 'framboise'];

const LOOK = {
  brocoli: [0x3f9a3a, [1, 1, 1]], tomate: [0xe8341c, [1, .86, 1]], avocat: [0x4f7a28, [.8, 1, .8]],
  oeuf: [0xf6efe4, [.78, 1, .78]], myrtille: [0x2b3a78, [1, .85, 1]], framboise: [0xd8264a, [.9, 1, .9]],
};

function build(type, THREE, seg) {
  const [color, s] = LOOK[type] || LOOK.tomate;
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, seg, seg >> 1),
    new THREE.MeshPhysicalMaterial({ color, roughness: .35, clearcoat: .4 }));
  m.scale.set(...s);
  m.castShadow = true;
  const g = new THREE.Group();
  g.add(m);
  return g;
}

export const makeFood = (type, THREE) => build(type, THREE, 48);
export const makeFoodLow = (type, THREE) => build(type, THREE, 16);
