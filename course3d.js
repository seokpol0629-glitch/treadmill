// 가상 코스 3D 렌더러 (three.js)
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const THEMES = [
  { n: '선셋 비치', skyTop: 0x2b5fa8, skyBot: 0xffb27a, sun: 0xfff1d6, sunPos: [-300, 120, -500], fog: 0xf3c9a8, fogD: [80, 650], ground: '#e8d1a0', ground2: '#dcc28c', curb: ['#ffffff', '#ff5a1f'], obj: 'palm', water: 0x1f7fbf, light: 1.25, amb: 0.9, bloom: 0.45, night: false },
  { n: '네온 시티', skyTop: 0x05060f, skyBot: 0x2a1446, sun: 0x8aa0ff, sunPos: [200, 220, -300], fog: 0x1a1030, fogD: [40, 420], ground: '#20232c', ground2: '#1b1e26', curb: ['#00e5ff', '#ff2bd6'], obj: 'city', water: null, light: 0.45, amb: 0.35, bloom: 1.1, night: true },
  { n: '알파인 숲', skyTop: 0x4a90d9, skyBot: 0xd8efff, sun: 0xffffff, sunPos: [250, 300, -200], fog: 0xcfe6f2, fogD: [70, 600], ground: '#4f8f3c', ground2: '#467f35', curb: ['#ffffff', '#2f6b3a'], obj: 'pine', water: null, light: 1.4, amb: 0.85, bloom: 0.3, night: false },
];

function tex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; if (rep) t.repeat.set(rep[0], rep[1]);
  t.anisotropy = 4; return t;
}
function noise(g, w, h, base, amt, n) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { const v = (Math.random() - .5) * amt; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
}

export function create(host, theme0) {
  const R = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  R.setPixelRatio(Math.min(devicePixelRatio || 1, 1.6));
  R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
  R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
  host.appendChild(R.domElement); R.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(62, 1, 0.1, 2000);
  const world = new THREE.Group(); scene.add(world);

  // ---- 코스 경로 (닫힌 곡선, 약 2.4km)
  const pts = [];
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * Math.PI * 2, r = 380 + Math.sin(i * 1.7) * 70 + Math.cos(i * 2.9) * 40;
    pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r * .75));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
  const LEN = curve.getLength(), N = 2400;
  const frames = curve.computeFrenetFrames(N, true);
  const P = curve.getSpacedPoints(N);
  const side = i => { const t = P[(i + 1) % N].clone().sub(P[i]).normalize(); return new THREE.Vector3(-t.z, 0, t.x).normalize(); };

  function ribbon(w0, w1, y, mat, vRep) {
    const g = new THREE.BufferGeometry(), pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const p = P[i % N], s = side(i % N);
      const a = p.clone().addScaledVector(s, w0), b = p.clone().addScaledVector(s, w1);
      pos.push(a.x, a.y + y, a.z, b.x, b.y + y, b.z);
      const v = i / N * LEN / vRep; uv.push(0, v, 1, v);
      if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; world.add(m); return m;
  }

  // 아스팔트 + 차선 텍스처
  const roadTex = tex(256, 512, (g, w, h) => {
    noise(g, w, h, '#3a3d42', .18, 9000);
    g.fillStyle = '#f2f2f2'; g.fillRect(10, 0, 8, h); g.fillRect(w - 18, 0, 8, h);
    g.fillStyle = '#ffd54a'; g.fillRect(w / 2 - 4, 40, 8, 180); g.fillRect(w / 2 - 4, 296, 8, 180);
  });
  const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughness: .85, metalness: .05 });
  ribbon(-4, 4, .06, roadMat, 24);

  const curbMats = [], curbTex = [];
  function curbs(th) {
    const t = tex(64, 256, (g, w, h) => { g.fillStyle = th.curb[0]; g.fillRect(0, 0, w, h); g.fillStyle = th.curb[1]; g.fillRect(0, 0, w, h / 2); });
    const m = new THREE.MeshStandardMaterial({ map: t, roughness: .6, emissive: th.night ? 0xffffff : 0x000000, emissiveMap: th.night ? t : null, emissiveIntensity: th.night ? 1.4 : 0 });
    curbMats.forEach(x => x.material.dispose()); curbTex.forEach(x => x.dispose());
    curbMats.length = 0; curbTex.length = 0; curbTex.push(t);
    curbMats.push(ribbon(-4.8, -4, .09, m, 4), ribbon(4, 4.8, .09, m, 4));
  }

  // 지면
  const groundMat = new THREE.MeshStandardMaterial({ roughness: 1 });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1400, 64), groundMat);
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; ground.receiveShadow = true; world.add(ground);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: 0x1f7fbf, roughness: .15, metalness: .4 }));
  water.rotation.x = -Math.PI / 2; water.position.y = -0.6; world.add(water);

  // 하늘
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color() }, bot: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, sunCol: { value: new THREE.Color() }, stars: { value: 0 } },
    vertexShader: 'varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform vec3 top,bot,sunDir,sunCol;uniform float stars;varying vec3 vP;
      float h(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,45.164)))*43758.5453);}
      void main(){float y=max(vP.y,0.);vec3 c=mix(bot,top,pow(y,.55));float s=max(dot(vP,normalize(sunDir)),0.);
      c+=sunCol*(pow(s,600.)*3.+pow(s,12.)*.35);
      if(stars>0.){vec3 q=floor(vP*400.);float st=step(.997,h(q))*smoothstep(.05,.3,vP.y);c+=vec3(st)*stars;}
      gl_FragColor=vec4(c,1.);}`
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), skyMat); scene.add(sky);

  // 조명
  const hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 1); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.3); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 400 });
  sun.shadow.bias = -0.0005; scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(0xffffff, .7); scene.add(fill, fill.target);

  // ---- 길가 오브젝트 (인스턴싱)
  const decor = new THREE.Group(); world.add(decor);
  const dummy = new THREE.Object3D();
  function place(count, fn, minD = 10) { const out = []; for (let k = 0; k < count; k++) { const i = Math.floor(Math.random() * N), s = side(i), sgn = Math.random() < .5 ? -1 : 1, d = minD + Math.random() * 60; const p = P[i].clone().addScaledVector(s, sgn * d); p.y = 0; out.push(fn(p, k)); } return out; }
  function inst(geo, mat, list, cast = true) { const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((o, k) => { dummy.position.copy(o.p); dummy.rotation.set(0, o.r || 0, 0); dummy.scale.setScalar(o.s || 1); if (o.sy) dummy.scale.y = o.sy; dummy.updateMatrix(); m.setMatrixAt(k, dummy.matrix); }); m.castShadow = cast; m.receiveShadow = true; decor.add(m); return m; }
  const lampsList = [];
  function buildDecor(th) {
    decor.clear(); lampsList.length = 0;
    if (th.obj === 'palm') {
      const L = place(260, p => ({ p, r: Math.random() * 6, s: .8 + Math.random() * .6 }));
      const trunk = new THREE.CylinderGeometry(.18, .32, 9, 7); trunk.translate(0, 4.5, 0); trunk.rotateZ(.08);
      inst(trunk, new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: .9 }), L);
      const leaf = new THREE.ConeGeometry(.9, 4.5, 4, 1); leaf.rotateZ(Math.PI / 2.4); leaf.scale(1, .25, 1);
      for (let a = 0; a < 6; a++) { const g = leaf.clone(); g.translate(1.9, 9.1, 0); g.rotateY(a * Math.PI / 3); inst(g, new THREE.MeshStandardMaterial({ color: a % 2 ? 0x2f9e4f : 0x3bb35c, roughness: .8 }), L); }
      const umb = place(40, p => ({ p, r: 0, s: 1 }));
      const pole = new THREE.CylinderGeometry(.05, .05, 2.6); pole.translate(0, 1.3, 0); inst(pole, new THREE.MeshStandardMaterial({ color: 0xffffff }), umb);
      const top = new THREE.ConeGeometry(1.6, .7, 10); top.translate(0, 2.7, 0); inst(top, new THREE.MeshStandardMaterial({ color: 0xff5a5a, roughness: .7 }), umb);
    } else if (th.obj === 'pine') {
      const L = place(700, p => ({ p, r: Math.random() * 6, s: .7 + Math.random() * .9 }), 13);
      const t = new THREE.CylinderGeometry(.2, .3, 2.2, 6); t.translate(0, 1.1, 0);
      inst(t, new THREE.MeshStandardMaterial({ color: 0x5b3d22 }), L);
      [[3.2, 4.2, 3.4], [2.5, 3.6, 5.6], [1.7, 3, 7.6]].forEach(([r, h, y], k) => { const c = new THREE.ConeGeometry(r, h, 8); c.translate(0, y, 0); inst(c, new THREE.MeshStandardMaterial({ color: [0x1f5f2e, 0x26703a, 0x2e7f44][k], roughness: .9, flatShading: true }), L); });
      const rocks = place(120, p => ({ p, r: Math.random() * 6, s: .6 + Math.random() * 1.6, sy: .5 + Math.random() * .4 }));
      inst(new THREE.DodecahedronGeometry(1.2, 0), new THREE.MeshStandardMaterial({ color: 0x8b8f96, flatShading: true }), rocks);
    } else {
      const win = tex(64, 128, (g, w, h) => { g.fillStyle = '#0c0f18'; g.fillRect(0, 0, w, h); for (let y = 4; y < h; y += 10) for (let x = 4; x < w; x += 12) { if (Math.random() < .55) { g.fillStyle = ['#ffd38a', '#9fe7ff', '#ff9ef0', '#fff3c4'][Math.floor(Math.random() * 4)]; g.fillRect(x, y, 6, 5); } } }, [2, 3]);
      const L = place(340, p => ({ p, r: Math.random() * 6, s: 1, sy: 1 }), 22);
      const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, .5, 0);
      const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x222634, map: win, emissive: 0xffffff, emissiveMap: win, emissiveIntensity: 1.6, roughness: .5, metalness: .3 }), L.length);
      L.forEach((o, k) => { const w = 8 + Math.random() * 14, h = 18 + Math.random() * 70; dummy.position.copy(o.p); dummy.rotation.set(0, o.r, 0); dummy.scale.set(w, h, w); dummy.updateMatrix(); m.setMatrixAt(k, dummy.matrix); });
      m.castShadow = false; m.receiveShadow = true; decor.add(m);
      // 가로등
      for (let i = 0; i < N; i += 40) for (const sg of [-1, 1]) { const p = P[i].clone().addScaledVector(side(i), sg * 6.2); lampsList.push({ p, r: 0 }); }
      const pole = new THREE.CylinderGeometry(.08, .1, 6); pole.translate(0, 3, 0);
      inst(pole, new THREE.MeshStandardMaterial({ color: 0x30343e, metalness: .6, roughness: .4 }), lampsList, false);
      const bulb = new THREE.SphereGeometry(.35, 10, 8); bulb.translate(0, 6.1, 0);
      inst(bulb, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x9fe7ff, emissiveIntensity: 4 }), lampsList, false);
    }
    // km 게이트 (아치)
    const gates = [];
    for (let km = 0; km * 1000 < LEN; km++) { const i = Math.floor(km * 1000 / LEN * N); gates.push({ i }); }
    gates.forEach(({ i }, k) => {
      const g = new THREE.Group(), p = P[i], s = side(i);
      const mat = new THREE.MeshStandardMaterial({ color: th.night ? 0x111111 : 0xffffff, emissive: th.night ? 0xff2bd6 : 0x000000, emissiveIntensity: th.night ? 2 : 0 });
      for (const sg of [-1, 1]) { const c = new THREE.Mesh(new THREE.BoxGeometry(.5, 6, .5), mat); c.position.copy(p).addScaledVector(s, sg * 5.6); c.position.y += 3; c.castShadow = true; g.add(c); }
      const bt = tex(512, 96, (gg, w, h) => { gg.fillStyle = '#ff5a1f'; gg.fillRect(0, 0, w, h); gg.fillStyle = '#fff'; gg.font = '900 64px "Noto Sans KR",sans-serif'; gg.textAlign = 'center'; gg.textBaseline = 'middle'; gg.fillText(k === 0 ? 'START' : `${k} KM`, w / 2, h / 2 + 4); });
      const ban = new THREE.Mesh(new THREE.BoxGeometry(11.8, 1.4, .3), [mat, mat, mat, mat, new THREE.MeshStandardMaterial({ map: bt, emissive: 0xffffff, emissiveMap: bt, emissiveIntensity: th.night ? 1.2 : .25 }), new THREE.MeshStandardMaterial({ map: bt })]);
      ban.position.copy(p); ban.position.y += 6.2; ban.lookAt(P[(i + 5) % N].clone().setY(ban.position.y)); ban.rotateY(Math.PI); g.add(ban);
      decor.add(g);
    });
  }

  // ---- 러너 (로우폴리 인체)
  const runner = new THREE.Group(); scene.add(runner);
  const skin = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .9, emissive: 0x8a8684, emissiveIntensity: 1 });
  const pink = new THREE.MeshStandardMaterial({ color: 0xffa3b8, roughness: .7 });
  const shirt = new THREE.MeshStandardMaterial({ color: 0x8b5cf6, roughness: .55 });
  const band = new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: .6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1d22, roughness: .6 });
  const shoe = new THREE.MeshStandardMaterial({ color: 0xa78bfa, roughness: .4, emissive: 0x7c3aed, emissiveIntensity: .2 });
  const cap = (r, l, m) => { const g = new THREE.CapsuleGeometry(r, l, 4, 10); g.translate(0, -l / 2 - r * .6, 0); const x = new THREE.Mesh(g, m); x.castShadow = true; return x; };
  const body = new THREE.Group(); runner.add(body); body.position.y = 1.02;
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.2, .42, 4, 12), shirt); torso.position.y = .34; torso.castShadow = true; body.add(torso);
  const headG = new THREE.Group(); headG.position.y = .84; body.add(headG);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.2, 20, 16), skin); head.scale.set(1, .92, .95); head.castShadow = true; headG.add(head);
  const hb = new THREE.Mesh(new THREE.TorusGeometry(.19, .035, 8, 24), band); hb.rotation.x = Math.PI / 2.3; hb.position.y = .06; headG.add(hb);
  const ears = [];
  for (const sg of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(sg * .08, .14, -.02); e.rotation.z = sg * -.18; headG.add(e);
    const o = new THREE.Mesh(new THREE.CapsuleGeometry(.055, .26, 4, 10), skin); o.position.y = .17; o.scale.z = .55; o.castShadow = true; e.add(o);
    const inn = new THREE.Mesh(new THREE.CapsuleGeometry(.03, .2, 4, 8), pink); inn.position.set(0, .17, .02); inn.scale.z = .4; e.add(inn);
    ears.push(e);
    const ck = new THREE.Mesh(new THREE.CircleGeometry(.04, 14), pink); ck.position.set(sg * .11, -.04, .175); ck.rotation.y = sg * .5; headG.add(ck);
    const ey = new THREE.Mesh(new THREE.SphereGeometry(.022, 10, 8), dark); ey.position.set(sg * .07, .02, .18); headG.add(ey);
  }
  const tail = new THREE.Mesh(new THREE.SphereGeometry(.08, 12, 10), skin); tail.position.set(0, -.02, -.2); body.add(tail);
  const shorts = new THREE.Mesh(new THREE.CylinderGeometry(.2, .21, .2, 12), dark); shorts.position.y = .03; body.add(shorts);
  function limb(x, y, upper, lower, m1, m2, foot) {
    const a = new THREE.Group(); a.position.set(x, y, 0); body.add(a); a.add(cap(.065, upper, m1));
    const b = new THREE.Group(); b.position.y = -upper - .1; a.add(b); b.add(cap(.055, lower, m2));
    if (foot) { const f = new THREE.Mesh(new THREE.BoxGeometry(.1, .07, .24), shoe); f.position.set(0, -lower - .16, .05); f.castShadow = true; b.add(f); }
    return [a, b];
  }
  const [lT, lS] = limb(-.11, -.02, .36, .36, skin, skin, true), [rT, rS] = limb(.11, -.02, .36, .36, skin, skin, true);
  const [lA, lF] = limb(-.27, .6, .24, .22, shirt, skin), [rA, rF] = limb(.27, .6, .24, .22, shirt, skin);
  const glow = new THREE.PointLight(0xffffff, 0, 14, 1.6); glow.position.set(0, 2.5, 1.5); runner.add(glow);
  const shadowBlob = new THREE.Mesh(new THREE.CircleGeometry(.5, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .25, depthWrite: false }));
  shadowBlob.rotation.x = -Math.PI / 2; runner.add(shadowBlob); shadowBlob.position.y = .08;

  // 속도선 파티클
  const SP = 220, spGeo = new THREE.BufferGeometry(), spPos = new Float32Array(SP * 6);
  spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
  const speedLines = new THREE.LineSegments(spGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 }));
  cam.add(speedLines); scene.add(cam);
  const spSeed = Array.from({ length: SP }, () => [(Math.random() - .5) * 8, (Math.random() - .5) * 5, -Math.random() * 30 - 2]);

  // 고스트 러너 (홀로그램)
  const ghost = new THREE.Group(); scene.add(ghost); ghost.visible = false;
  const gMat = new THREE.MeshStandardMaterial({ color: 0x66e0ff, emissive: 0x33ccff, emissiveIntensity: 1.6, transparent: true, opacity: .45, depthWrite: false });
  const gb = new THREE.Mesh(new THREE.CapsuleGeometry(.2, .55, 4, 10), gMat); gb.position.y = 1.25; ghost.add(gb);
  const gh = new THREE.Mesh(new THREE.SphereGeometry(.14, 14, 10), gMat); gh.position.y = 1.85; ghost.add(gh);
  const gl1 = new THREE.Mesh(new THREE.CapsuleGeometry(.07, .7, 4, 8), gMat), gl2 = gl1.clone(); gl1.position.set(-.1, .5, 0); gl2.position.set(.1, .5, 0); ghost.add(gl1, gl2);
  const gRing = new THREE.Mesh(new THREE.RingGeometry(.35, .5, 24), new THREE.MeshBasicMaterial({ color: 0x66e0ff, transparent: true, opacity: .6, side: THREE.DoubleSide })); gRing.rotation.x = -Math.PI / 2; gRing.position.y = .1; ghost.add(gRing);
  let ghostD = null;

  // 날씨 파티클
  const WN = 1600, wGeo = new THREE.BufferGeometry(), wPos = new Float32Array(WN * 6), wSeed = [];
  for (let k = 0; k < WN; k++) wSeed.push([(Math.random() - .5) * 60, Math.random() * 30, (Math.random() - .5) * 60, .6 + Math.random() * .8]);
  wGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
  const rain = new THREE.LineSegments(wGeo, new THREE.LineBasicMaterial({ color: 0xaecbff, transparent: true, opacity: .55 }));
  const sGeo = new THREE.BufferGeometry(), sPos = new Float32Array(WN * 3); sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  const snow = new THREE.Points(sGeo, new THREE.PointsMaterial({ color: 0xffffff, size: .18, transparent: true, opacity: .9, depthWrite: false }));
  rain.frustumCulled = snow.frustumCulled = false; scene.add(rain, snow); rain.visible = snow.visible = false;
  let weather = 0;
  const WEATHER = ['맑음', '비', '눈'];
  function setWeather(k) {
    weather = k % 3; rain.visible = weather === 1; snow.visible = weather === 2;
    if (!th) return;
    scene.fog.near = weather ? th.fogD[0] * .5 : th.fogD[0]; scene.fog.far = weather ? th.fogD[1] * .55 : th.fogD[1];
    sun.intensity = th.light * (weather === 1 ? .45 : weather === 2 ? .75 : 1);
    roadMat.roughness = weather === 1 ? .35 : .85; roadMat.metalness = weather === 1 ? .35 : .05;
  }

  // 후처리
  const composer = new EffectComposer(R);
  composer.addPass(new RenderPass(scene, cam));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .5, .5, .85); composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let th = null;
  function setTheme(k) {
    th = THEMES[k % THEMES.length];
    skyMat.uniforms.top.value.set(th.skyTop); skyMat.uniforms.bot.value.set(th.skyBot);
    skyMat.uniforms.sunDir.value.set(...th.sunPos).normalize(); skyMat.uniforms.sunCol.value.set(th.sun);
    skyMat.uniforms.stars.value = th.night ? 1 : 0;
    scene.fog = new THREE.Fog(th.fog, th.fogD[0], th.fogD[1]);
    hemi.intensity = th.amb; hemi.color.set(th.night ? 0x6a5cff : 0xffffff); hemi.groundColor.set(th.night ? 0x200a30 : 0x5a5033);
    sun.intensity = th.light; sun.color.set(th.sun);
    groundMat.map && groundMat.map.dispose();
    groundMat.map = tex(256, 256, (g, w, h) => noise(g, w, h, th.ground, .22, 6000), [260, 260]); groundMat.needsUpdate = true;
    water.visible = !!th.water; if (th.water) water.material.color.set(th.water);
    glow.intensity = th.night ? 6 : 0;
    bloom.strength = th.bloom; R.toneMappingExposure = th.night ? 1.2 : 1.05;
    curbs(th); buildDecor(th); setWeather(weather);
  }
  setTheme(theme0 || 0);

  function resize() { const w = host.clientWidth, h = host.clientHeight; R.setSize(w, h, false); composer.setSize(w, h); bloom.resolution.set(w / 2, h / 2); cam.aspect = w / h; cam.updateProjectionMatrix(); }
  resize(); addEventListener('resize', resize);

  // 상태
  let camInit = false, dist = 0, ph = 0, last = performance.now(), camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), pitch = 0, fov = 62, raf = 0, alive = true, getState = null, lowQ = false, fpsAcc = 0, fpsN = 0, sprint = 0;
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  function frame(t) {
    if (!alive) return;
    const dt = Math.min(.1, (t - last) / 1000); last = t;
    const S = getState ? getState() : { spd: 0, inc: 0 };
    const spd = S.spd || 0, ms = spd / 3.6;
    dist = S.dist != null ? ((S.dist % LEN) + LEN) % LEN : (dist + ms * dt) % LEN;
    const u = dist / LEN, u2 = ((dist + 1.5) / LEN) % 1, ahead = curve.getPointAt(((dist + 14) / LEN) % 1);
    const p = curve.getPointAt(u), q = curve.getPointAt(u2);
    runner.position.copy(p); runner.position.y += .06; runner.lookAt(q.x, runner.position.y, q.z);
    // 경사: 세계를 러너 기준으로 기울여 오르막 연출
    pitch += ((S.inc || 0) - pitch) * Math.min(1, dt * 1.5);
    // 달리기 동작
    const cad = spd <= 0 ? 0 : spd < 7 ? 8.5 : 11 + (spd - 7) * .5; ph += dt * cad;
    const run = spd >= 7, amp = spd <= 0 ? 0 : run ? .95 : .55, s1 = Math.sin(ph);
    lT.rotation.x = s1 * amp; rT.rotation.x = -s1 * amp;
    lS.rotation.x = Math.max(0, -Math.cos(ph)) * (run ? 1.5 : .7) + .05; rS.rotation.x = Math.max(0, Math.cos(ph)) * (run ? 1.5 : .7) + .05;
    lA.rotation.x = -s1 * amp * .9; rA.rotation.x = s1 * amp * .9; lF.rotation.x = rF.rotation.x = -(run ? 1.4 : .9);
    ears.forEach((e, k) => { e.rotation.x = -.15 - Math.abs(Math.sin(ph)) * (spd > 0 ? .35 : .05) - (run ? .25 : 0); });
    body.position.y = 1.02 + Math.abs(Math.cos(ph)) * (run ? .07 : .03); body.rotation.x = (run ? .18 : .06) + pitch * .012;
    if (spd <= 0) { lT.rotation.x = rT.rotation.x = lA.rotation.x = rA.rotation.x = 0; lS.rotation.x = rS.rotation.x = .05; lF.rotation.x = rF.rotation.x = -.3; }
    // 카메라 (추격)
    const fwd = tmp.copy(q).sub(p).setY(0).normalize();
    const back = p.clone().addScaledVector(fwd, -6.5);
    tmp.copy(back); tmp.y += 2.6 - pitch * .06; tmp2.copy(ahead); tmp2.y += 1.2 + pitch * .16;
    if (!camInit) { camPos.copy(tmp); camLook.copy(tmp2); camInit = true; }
    camPos.lerp(tmp, Math.min(1, dt * 4)); camLook.lerp(tmp2, Math.min(1, dt * 4));
    cam.position.copy(camPos); cam.position.y += Math.sin(ph * 2) * .02 * (spd > 0); cam.lookAt(camLook);
    sprint += ((spd >= 9 ? 1 : 0) - sprint) * Math.min(1, dt * 3);
    const tf = 62 + sprint * 10 + Math.min(spd, 9) * .4; if (Math.abs(tf - fov) > .01) { fov += (tf - fov) * Math.min(1, dt * 3); cam.fov = fov; cam.updateProjectionMatrix(); }
    // 속도선
    speedLines.material.opacity = sprint * .55;
    if (sprint > .02) { for (let k = 0; k < SP; k++) { const sd = spSeed[k]; sd[2] += ms * dt * 3; if (sd[2] > -1) sd[2] = -30; const o = k * 6; spPos[o] = sd[0]; spPos[o + 1] = sd[1]; spPos[o + 2] = sd[2]; spPos[o + 3] = sd[0]; spPos[o + 4] = sd[1]; spPos[o + 5] = sd[2] - 1.5 - ms * .2; } spGeo.attributes.position.needsUpdate = true; }
    // 고스트
    if (S.ghost != null) {
      ghost.visible = true; const gd = ((S.ghost % LEN) + LEN) % LEN, gp = curve.getPointAt(gd / LEN), gq = curve.getPointAt(((gd + 1.5) / LEN) % 1);
      const gs = new THREE.Vector3(-(gq.z - gp.z), 0, gq.x - gp.x).normalize();
      ghost.position.copy(gp).addScaledVector(gs, 1.7); ghost.lookAt(gq.x + gs.x * 1.7, ghost.position.y, gq.z + gs.z * 1.7);
      const gph = ph * 1.0; gl1.rotation.x = Math.sin(gph) * .6; gl2.rotation.x = -Math.sin(gph) * .6; ghost.position.y = Math.abs(Math.cos(gph)) * .05;
      gMat.opacity = .35 + Math.sin(t / 300) * .08;
    } else ghost.visible = false;
    // 날씨
    if (weather === 1) { for (let k = 0; k < WN; k++) { const w = wSeed[k]; w[1] -= dt * 22 * w[3]; if (w[1] < 0) w[1] = 30; const o = k * 6, x = cam.position.x + w[0], y = cam.position.y - 3 + w[1], z = cam.position.z + w[2]; wPos[o] = x; wPos[o + 1] = y; wPos[o + 2] = z; wPos[o + 3] = x + .05; wPos[o + 4] = y - .7; wPos[o + 5] = z; } wGeo.attributes.position.needsUpdate = true; }
    if (weather === 2) { for (let k = 0; k < WN; k++) { const w = wSeed[k]; w[1] -= dt * 1.6 * w[3]; if (w[1] < 0) w[1] = 30; const o = k * 3; sPos[o] = cam.position.x + w[0] + Math.sin(t / 900 + k) * .6; sPos[o + 1] = cam.position.y - 3 + w[1]; sPos[o + 2] = cam.position.z + w[2]; } sGeo.attributes.position.needsUpdate = true; }
    // 그림자 카메라 추적
    sun.position.copy(p).add(tmp.set(...th.sunPos).normalize().multiplyScalar(120)); sun.target.position.copy(p);
    sky.position.copy(cam.position); fill.position.copy(cam.position).add(tmp.set(0, 3, 0)); fill.target.position.copy(p);
    // 성능 자동 조절
    fpsAcc += dt; fpsN++; if (fpsAcc > 3) { const f = fpsN / fpsAcc; if (!lowQ && f < 38) { lowQ = true; R.shadowMap.enabled = false; bloom.enabled = false; R.setPixelRatio(1); resize(); } fpsAcc = 0; fpsN = 0; }
    composer.render();
    raf = requestAnimationFrame(frame);
  }
  return {
    start(fn) { getState = fn; alive = true; last = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); },
    stop() { alive = false; cancelAnimationFrame(raf); },
    setTheme(k) { setTheme(k); }, setWeather(k) { setWeather(k); return WEATHER[weather]; }, weatherName() { return WEATHER[weather]; },
    setShirt(c) { shirt.color.set(c); }, dist() { return dist; }, len: LEN, themeName(k) { return THEMES[k % THEMES.length].n; }, themes: THEMES.length,
    progress() { return dist / LEN; }, path() { return P.filter((_, i) => i % 24 === 0).map(v => [v.x, v.z]); }, resize,
  };
}
