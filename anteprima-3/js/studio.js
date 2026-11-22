/* Ambiente di studio fotografico per i riflessi.
   Il file Blender non contiene luci: qui è costruito uno studio con softbox grandi e morbide
   (cupola grigio caldo come il fondale del modello), così le superfici riflettono
   fasce di luce sfumate e non punti luminosi o specchi. */
export function createStudio(THREE) {
  const scene = new THREE.Scene();
  const basic = (hex, k = 1) => {
    const c = new THREE.Color(hex);
    c.multiplyScalar(k);
    return new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide });
  };
  // cupola grigio caldo (colore del fondale del modello)
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), basic('#a39d95', 0.8)));
  // pavimento un po' più scuro
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), basic('#6f6a64', 0.9));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -8;
  scene.add(floor);
  // softbox: [larghezza, altezza, posizione, intensità, colore]
  const box = (w, h, pos, k, hex) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), basic(hex, k));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  box(30, 20, [-24, 22, 26], 5.5, '#fff3e4');  // principale: grande, in alto a sinistra davanti
  box(34, 9, [30, 6, 16], 2.2, '#eef5ff');     // striscia di riempimento a destra
  box(46, 30, [0, 40, 2], 2.0, '#ffffff');     // soffitto morbido
  box(14, 32, [18, 8, -32], 1.5, '#fff6ea');   // taglio da dietro, caldo e tenue
  return scene;
}
