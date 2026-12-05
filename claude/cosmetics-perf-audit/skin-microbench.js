// Character-skin first-sight cost breakdown (cosmetics audit 2026-12-05). Run in a page with no CSP.
// Times, per skin: fetch, GLB parse (meshopt + image decode), each texture's GPU upload,
// shader compile+link (first skin only: the rest share the program), first draw (geometry upload).
const V = "0.186.1";
const THREE = await import(`https://esm.sh/three@${V}`);
const { GLTFLoader } = await import(`https://esm.sh/three@${V}/examples/jsm/loaders/GLTFLoader.js`);
const { MeshoptDecoder } = await import(`https://esm.sh/three@${V}/examples/jsm/libs/meshopt_decoder.module.js`);
const canvas = document.createElement("canvas");
canvas.width = 1536; canvas.height = 730;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.shadowMap.enabled = true;
const gl = renderer.getContext();
const px = new Uint8Array(4);
const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1));
const sun = new THREE.DirectionalLight(0xffffff, 2); sun.castShadow = true; sun.position.set(5, 10, 5); scene.add(sun);
const camera = new THREE.PerspectiveCamera(60, 1536 / 730, 0.1, 100); camera.position.set(0, 1.5, 4); camera.lookAt(0, 1, 0);
renderer.render(scene, camera); sync();
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
const out = [];
for (const name of ["the_champion", "mad_queen", "woodland_ghillie"]) {
  const r = { skin: name };
  let t = performance.now();
  const data = await fetch(`/fps/models/skins/${name}.glb`).then((x) => x.arrayBuffer());
  r.fetchMs = +(performance.now() - t).toFixed(1); r.mb = +(data.byteLength / 1048576).toFixed(2);
  t = performance.now();
  const gltf = await loader.parseAsync(data, "/fps/models/skins/");
  r.parseMs = +(performance.now() - t).toFixed(1);
  const texs = new Set(); let tris = 0;
  gltf.scene.traverse((o) => { if (o.isMesh) { tris += (o.geometry.index?.count ?? 0) / 3;
    for (const v of Object.values(o.material)) if (v && v.isTexture) texs.add(v); o.frustumCulled = false; o.castShadow = true; } });
  r.ktris = Math.round(tris / 1000);
  r.uploads = [];
  for (const tex of texs) { t = performance.now(); renderer.initTexture(tex); sync();
    r.uploads.push(`${tex.image.width}:${(performance.now() - t).toFixed(1)}`); }
  scene.add(gltf.scene);
  t = performance.now(); renderer.compile(scene, camera); sync(); r.compileMs = +(performance.now() - t).toFixed(1);
  t = performance.now(); renderer.render(scene, camera); sync(); r.firstDrawMs = +(performance.now() - t).toFixed(1);
  t = performance.now(); renderer.render(scene, camera); sync(); r.secondDrawMs = +(performance.now() - t).toFixed(1);
  r.programs = renderer.info.programs.length;
  scene.remove(gltf.scene);
  out.push(r);
}
renderer.dispose();
window.__skinBench = out;
JSON.stringify(out);
