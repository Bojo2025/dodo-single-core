import * as THREE from "three";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
const assets={}; const P={phase:0}; const clamp=THREE.MathUtils.clamp,lerp=THREE.MathUtils.lerp;
const FOOT_BONES = ['Bone006_Armature002', 'Bone007_Armature002'];     // left (-x) / right (+x) foot (single bone per leg)
const RIG_BONES = { hip: 'Bone_Armature002', spine: 'Bone001_Armature002', chest: 'Bone002_Armature002', neck1: 'Bone003_Armature002', neck2: 'Bone004_Armature002', neck3: 'Bone005_Armature002', head: 'Bone009_Armature002' };
function prepDodo() {
  const scene = assets.dodo.scene;
  scene.updateMatrixWorld(true);
  const bones = {}; scene.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  // The exported eye mesh (Sphere.001_0) lost its node transform (sits ~60 units off the head), so hide it and
  // build two small glossy eyes that are attached to the head bone instead.
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.frustumCulled = false; o.castShadow = true;
    if (o.name.startsWith('Sphere001')) { o.visible = false; return; }
    if (o.material) { o.material.side = THREE.FrontSide; if (o.material.metalness > 0.2) o.material.metalness = 0.05; }
  });
  const head = bones[RIG_BONES.head];
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.15, metalness: 0.1 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), eyeMat); eye.name = 'dodoEye';
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), glintMat); glint.position.set(sx * 0.03, 0.06, 0.1); eye.add(glint);
    eye.position.set(sx * 0.47, 3.46, 2.62); scene.add(eye); head.attach(eye); eye.castShadow = false;
  }
  scene.updateMatrixWorld(true);
  // Size from the bind pose of the body + claws (skinned bounding box). Feet soles sit at the bottom.
  const box = new THREE.Box3();
  scene.traverse((o) => { if (o.isSkinnedMesh && o.visible) { o.computeBoundingBox(); const b = o.boundingBox.clone().applyMatrix4(o.matrixWorld); box.union(b); } });
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const h = 1.7, k = h / size.y;
  // Rig helper data: how to express "scene-space" offsets (forward / up / side) in the parent space of the foot bones.
  const par = bones[FOOT_BONES[0]].parent; par.updateWorldMatrix(true, false);
  const pm = new THREE.Matrix4().extractRotation(par.matrixWorld); // rotation only
  const ps = new THREE.Vector3().setFromMatrixScale(par.matrixWorld).x;
  const inv = pm.clone().invert();
  const pq = new THREE.Quaternion().setFromRotationMatrix(pm);
  const rest = {}; for (const n of [...FOOT_BONES, ...Object.values(RIG_BONES)]) rest[n] = { p: bones[n].position.clone(), q: bones[n].quaternion.clone() };
  assets.dodoRig = { inv, pq, ps, rest };
  assets.dodoInfo = { size: size.toArray(), k, bones: Object.keys(bones).length, clips: assets.dodo.animations.map((a) => a.name + ':' + a.duration) };
  const inner = new THREE.Group(); inner.add(scene);
  scene.position.set(-c.x, -box.min.y, -c.z);
  inner.scale.setScalar(k);
  inner.rotation.y = Math.PI; // model faces +Z -> run toward -Z
  assets.dodoTemplate = inner;
}
export function makeDodo(tint) {
  const g = SkeletonUtils.clone(assets.dodoTemplate);
  if (tint !== undefined) g.traverse((o) => { if (o.isSkinnedMesh && o.visible && o.material && o.material.map) { o.material = o.material.clone(); o.material.color.set(tint); } }); // colour variant: multiply the texture
  const bones = {}; g.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  const clip = assets.dodo.animations[0], tracks = [];
  for (const t of clip.tracks) {
    const [node, prop] = t.name.split('.'); if (prop !== 'quaternion' || !bones[node] || t.times.length < 2) continue; // foot position/rotation is driven procedurally
    tracks.push({ bone: bones[node], interp: t.createInterpolant() });
  }
  const sample = (time) => { const tt = time % clip.duration; for (const k of tracks) { const r = k.interp.evaluate(tt); k.bone.quaternion.set(r[0], r[1], r[2], r[3]); } };
  g.userData.rig = { bones, sample, duration: clip.duration, ...assets.dodoRig };
  return g;
}
const _v3 = new THREE.Vector3(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _eu = new THREE.Euler();
const FOOT = { A: 1.5, H: 1.3 };                           // run stride half-length / foot lift (model units, dodo ~9.7 tall)
const sstep = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
// foot trajectory for cycle position u in [0,1): stance (foot on ground sweeps back), swing (foot lifts and reaches forward)
function runFoot(u, out) {
  u = ((u % 1) + 1) % 1;
  if (u < 0.5) { out[0] = FOOT.A * (1 - 4 * u); out[1] = 0; out[2] = u > 0.4 ? -0.35 * ((u - 0.4) / 0.1) : 0; }
  else { const v = (u - 0.5) / 0.5, e = sstep(v); out[0] = -FOOT.A + 2 * FOOT.A * e; out[1] = FOOT.H * Math.sin(Math.PI * Math.pow(v, 0.8)); out[2] = -0.35 - 0.35 * Math.sin(Math.PI * v) + 0.7 * v * v; }
  return out;
}
const _f0 = [0, 0, 0], _f1 = [0, 0, 0];
function addBone(rig, name, x, y, z) { // extra local rotation (positive x = lean forward / head down) on top of the clip
  const b = rig.bones[name]; if (!b) return; _eu.set(x, y, z); b.quaternion.multiply(_qa.setFromEuler(_eu));
}
function driveFoot(rig, name, fwd, up, pitch, side) {
  const b = rig.bones[name], r = rig.rest[name]; if (!b) return;
  _v3.set(side || 0, up, fwd).applyMatrix4(rig.inv).multiplyScalar(1 / rig.ps); b.position.copy(r.p).add(_v3);
  _qa.setFromAxisAngle(_v3.set(1, 0, 0), pitch);                      // pitch about the scene-space side axis (+ = toes down)
  _qb.copy(rig.pq).invert(); _qc.copy(_qb).multiply(_qa).multiply(rig.pq); b.quaternion.copy(_qc).multiply(r.q);
}
function poseDodo(dt, run, air, slide, spd) {
  const rig = P.dodo.userData.rig; if (!rig) return;
  const k = 1 - Math.exp(-dt * 14);
  P.bRun = lerp(P.bRun || 0, run ? 1 : 0, k); P.bAir = lerp(P.bAir || 0, air ? 1 : 0, 1 - Math.exp(-dt * 18)); P.bSlide = lerp(P.bSlide || 0, slide ? 1 : 0, 1 - Math.exp(-dt * 20));
  P.clipT = (P.clipT || 0) + dt * (0.9 + spd * 0.05); rig.sample(P.clipT);                // idle clip: breathing, beak, neck sway
  const u = P.phase / (Math.PI * 2);
  runFoot(u, _f0); runFoot(u + 0.5, _f1);
  const br = P.bRun, ba = P.bAir, bs = P.bSlide;
  // air tuck: legs pulled up and forward, slight alternate; slide: feet trail behind, toes up
  const tuck = [[1.0, 1.7, 0.55], [0.5, 2.1, 0.7]], trail = [[-1.7, 0.7, -0.5], [-2.1, 1.0, -0.5]];
  const feet = [_f0, _f1], names = ['Bone006_Armature002', 'Bone007_Armature002'];
  for (let i = 0; i < 2; i++) {
    const f = feet[i]; let fw = f[0] * br, up = f[1] * br, pi = f[2] * br;
    fw = lerp(fw, tuck[i][0], ba); up = lerp(up, tuck[i][1], ba); pi = lerp(pi, tuck[i][2], ba);
    fw = lerp(fw, trail[i][0], bs); up = lerp(up, trail[i][1], bs); pi = lerp(pi, trail[i][2], bs);
    driveFoot(rig, names[i], fw, up, pi, 0);
  }
  // body: lean, step bounce through the spine, head stays level-ish and bobs forward on every step
  const ph = P.phase, bob2 = Math.sin(ph * 2);
  const lean = br * 0.12 + ba * 0.05 + bs * 0.55;
  addBone(rig, 'Bone_Armature002', lean + br * bob2 * 0.04, 0, br * Math.sin(ph) * 0.06);
  addBone(rig, 'Bone001_Armature002', br * 0.02 * bob2 + bs * 0.1, 0, br * Math.sin(ph) * 0.05);
  const headUp = -(lean + br * 0.1) * 0.9 + bs * -0.25 + ba * -0.1;
  addBone(rig, 'Bone003_Armature002', headUp * 0.35 + br * bob2 * 0.05, 0, -br * Math.sin(ph) * 0.04);
  addBone(rig, 'Bone004_Armature002', headUp * 0.35 - br * bob2 * 0.07, 0, -br * Math.sin(ph) * 0.04);
  addBone(rig, 'Bone005_Armature002', headUp * 0.3 + br * bob2 * 0.06 + ba * 0.1, 0, 0);
}

export function loadDodo(gltf){assets.dodo=gltf;prepDodo();P.dodo=makeDodo();return P.dodo;}
export function animateDodo(dt,run,air,spd){P.phase+=dt*(6+spd*0.75)*(air?0.4:1);poseDodo(dt,run,air,false,spd);}
