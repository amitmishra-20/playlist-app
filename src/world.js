/* MIDNIGHT FM — illustrated highway world (three.js)
   The car never moves; the world streams past a treadmill driven by
   one distance scalar D. Everything derives its position from D so
   curves stay coherent.

   Detail pass: filmic tone mapping, undulating vertex-coloured ground,
   merged-canopy trees + bushes + rocks with blob shadows, continuous
   guardrails, cat-eye road reflectors that ignite at night, parallax
   ridge silhouettes, dusk-tinted cloud sprites, birds, and a distant
   city skyline that lights up as the sun sets. */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* road curvature */
const CURVE_A = 7.5, FREQ_A = 0.0105, PHASE_A = 1.7;
const CURVE_B = 3.2, FREQ_B = 0.0043, PHASE_B = 4.2;
const curveX  = (d) => CURVE_A * Math.sin(d * FREQ_A + PHASE_A) + CURVE_B * Math.sin(d * FREQ_B + PHASE_B);
const curveDX = (d) => CURVE_A * FREQ_A * Math.cos(d * FREQ_A + PHASE_A) + CURVE_B * FREQ_B * Math.cos(d * FREQ_B + PHASE_B);

/* road is 18 m wide, median at local x = 0. +2.25 puts OUR lane centre
   under the camera. carX then sweeps across the carriageway. */
const LANE_SHIFT = 2.25;

/* palette stops [day-dusk, night] */
const SKY_TOP  = [new THREE.Color("#3f5a9e"), new THREE.Color("#090d20")];
const SKY_MID  = [new THREE.Color("#c97f5a"), new THREE.Color("#131a33")];
const SKY_HOR  = [new THREE.Color("#ffd9a3"), new THREE.Color("#222b4d")];
const FOG_C    = [new THREE.Color("#f2bd8f"), new THREE.Color("#151c37")];
const SUN_C    = [new THREE.Color("#ffe9c4"), new THREE.Color("#ff7a45")];
const HILL_C   = [new THREE.Color("#6b6a8f"), new THREE.Color("#161d33")];
const HILL_FAR = [new THREE.Color("#8f83a8"), new THREE.Color("#1b2240")];
const RAIL_C   = [new THREE.Color("#9aa2b5"), new THREE.Color("#2c3448")];
const STUD_DAY = new THREE.Color("#3d424e");
const STUD_NGT = new THREE.Color("#ffcf8a");

export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(FOG_C[0].clone(), 70, 320);

    this.camera = new THREE.PerspectiveCamera(66, 1, 0.1, 900);
    this.camera.position.set(0, 1.16, 0);

    /* state */
    this.D = 0;
    this.speedMS = 0;
    this.carX = 0;
    this.night = 0;
    this.headlights = false;
    this._mouse = { x: 0, y: 0 };
    this._elapsed = 0;

    this._buildLights();
    this._buildSky();
    this._buildRoad();
    this._buildGround();
    this._buildScenery();
    this._buildTraffic();
    this._buildHeadlights();

    this.resize();
    addEventListener("resize", () => this.resize());
    addEventListener("mousemove", (e) => {
      this._mouse.x = (e.clientX / innerWidth) * 2 - 1;
      this._mouse.y = (e.clientY / innerHeight) * 2 - 1;
    });
  }

  /* ─────────────────────────── sky ─────────────────────── */
  _buildSky() {
    this.skyUni = {
      top:    { value: SKY_TOP[0].clone() },
      mid:    { value: SKY_MID[0].clone() },
      hor:    { value: SKY_HOR[0].clone() },
      sunDir: { value: new THREE.Vector3(-0.34, 0.16, -1).normalize() },
      sunCol: { value: SUN_C[0].clone() },
      night:  { value: 0 },
    };
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(760, 32, 18),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: this.skyUni,
        vertexShader: `
          varying vec3 vDir;
          void main(){ vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `
          varying vec3 vDir;
          uniform vec3 top, mid, hor, sunDir, sunCol; uniform float night;
          void main(){
            float h = clamp(vDir.y, 0.0, 1.0);
            vec3 col = mix(hor, mid, smoothstep(0.0, 0.18, h));
            col = mix(col, top, smoothstep(0.14, 0.62, h));
            float s = max(dot(vDir, normalize(sunDir)), 0.0);
            col += sunCol * (pow(s, 200.0) * 1.4 + pow(s, 12.0) * 0.45 * (1.0-night));
            gl_FragColor = vec4(col, 1.0);
          }`,
      })
    );
    sky.frustumCulled = false;
    this.scene.add(sky);

    /* stars */
    const starGeo = new THREE.BufferGeometry();
    const pos = [];
    for (let i = 0; i < 460; i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 0.85);
      pos.push(700 * Math.sin(ph) * Math.cos(th), 700 * Math.cos(ph) + 30, 700 * Math.sin(ph) * Math.sin(th));
    }
    starGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
      color: 0xcfe0ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false,
    }));
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);

    /* sun: core + wide haze */
    this.sunSpr = new THREE.Sprite(new THREE.SpriteMaterial({
      map: radialTex("255,236,200"), transparent: true, depthWrite: false, fog: false, opacity: 0.95,
    }));
    this.sunSpr.scale.setScalar(230);
    this.scene.add(this.sunSpr);
    this.sunHaze = new THREE.Sprite(new THREE.SpriteMaterial({
      map: radialTex("255,190,130", false, 0.5), transparent: true, depthWrite: false,
      fog: false, opacity: 0.22, blending: THREE.AdditiveBlending,
    }));
    this.sunHaze.scale.setScalar(720);
    this.scene.add(this.sunHaze);

    this.moonSpr = new THREE.Sprite(new THREE.SpriteMaterial({
      map: radialTex("214,228,255", true), transparent: true, depthWrite: false, fog: false, opacity: 0,
    }));
    this.moonSpr.scale.setScalar(46);
    this.moonSpr.position.set(240, 210, -520);
    this.scene.add(this.moonSpr);
    this.moonHalo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: radialTex("190,210,255", false, 0.5), transparent: true, depthWrite: false,
      fog: false, opacity: 0, blending: THREE.AdditiveBlending,
    }));
    this.moonHalo.scale.setScalar(150);
    this.moonHalo.position.copy(this.moonSpr.position);
    this.scene.add(this.moonHalo);

    /* clouds — painterly clusters of overlapping soft puffs */
    this.clouds = [];
    this.cloudDay = new THREE.Color("#efc3b8");
    this.cloudNight = new THREE.Color("#232a45");
    const puffTex = radialTex("239,195,184", false, 0.85);
    for (let i = 0; i < 5; i++) {
      const grp = new THREE.Group();
      const puffs = 3 + ((Math.random() * 2) | 0);
      for (let p = 0; p < puffs; p++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({
          map: puffTex, transparent: true, depthWrite: false,
          fog: false, opacity: 0.3 + Math.random() * 0.2,
        }));
        const pw = 70 + Math.random() * 90;
        s.scale.set(pw, pw * (0.26 + Math.random() * 0.14), 1);
        s.position.set((p - puffs / 2) * 48 + (Math.random() - 0.5) * 34,
                       (Math.random() - 0.5) * 15, -450 - Math.random() * 180);
        s.userData.o = 0.3 + Math.random() * 0.2;
        grp.add(s);
      }
      grp.position.x = (Math.random() - 0.5) * 480;
      grp.userData.v = 1.2 + Math.random() * 1.6;
      this.clouds.push(grp); this.scene.add(grp);
    }

    /* shooting star */
    this.shoot = new THREE.Sprite(new THREE.SpriteMaterial({
      map: streakTex(), transparent: true, depthWrite: false, fog: false, opacity: 0,
    }));
    this.shoot.scale.set(110, 2.4, 1);
    this._shootT = -1;
    this.scene.add(this.shoot);

    /* birds */
    this.birds = [];
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Sprite(new THREE.SpriteMaterial({
        map: birdTex(), transparent: true, depthWrite: false, fog: false, opacity: 0.75,
      }));
      b.scale.set(4.5, 2.2, 1);
      b.position.set((Math.random() - 0.5) * 300, 60 + Math.random() * 50, -220 - Math.random() * 160);
      b.userData = { vx: 6 + Math.random() * 5, ph: Math.random() * 6 };
      this.birds.push(b); this.scene.add(b);
    }
  }

  _buildLights() {
    this.hemi = new THREE.HemisphereLight(0xbfd0ff, 0x4a4436, 1.0);
    this.scene.add(this.hemi);
    this.dir = new THREE.DirectionalLight(0xffca90, 1.4);
    this.dir.position.set(-60, 42, -110);
    this.scene.add(this.dir);
    this.fill = new THREE.DirectionalLight(0x8090c0, 0.25);
    this.fill.position.set(50, 30, 60);
    this.scene.add(this.fill);
  }

  /* ────────────────────────── road ─────────────────────── */
  _roadTexture() {
    const cv = document.createElement("canvas");
    cv.width = 256; cv.height = 1024;
    const g = cv.getContext("2d");

    g.fillStyle = "#2b2e3a"; g.fillRect(0, 0, 256, 1024);
    for (let i = 0; i < 2200; i++) {
      g.fillStyle = Math.random() > 0.5 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.06)";
      g.fillRect(Math.random() * 256, Math.random() * 1024, 2, 2);
    }
    // wheel-track polish (darker bands where tyres run)
    g.fillStyle = "rgba(10,11,16,0.16)";
    [0.125, 0.375, 0.625, 0.875].forEach((cx) => {
      g.fillRect(cx * 256 - 17, 0, 10, 1024);
      g.fillRect(cx * 256 + 7, 0, 10, 1024);
    });
    // tar patches + cracks
    for (let i = 0; i < 9; i++) {
      const px = Math.random() * 236, py = Math.random() * 984;
      g.fillStyle = "rgba(12,13,18,0.28)";
      g.beginPath(); g.ellipse(px + 10, py + 20, 8 + Math.random() * 16, 5 + Math.random() * 9, Math.random(), 0, 7); g.fill();
    }
    g.strokeStyle = "rgba(10,11,15,0.4)"; g.lineWidth = 1.4;
    for (let i = 0; i < 7; i++) {
      let x = Math.random() * 256, y = Math.random() * 1024;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 26; y += Math.random() * 30; g.lineTo(x, y); }
      g.stroke();
    }
    // shoulders fade out
    const sh = g.createLinearGradient(0, 0, 256, 0);
    sh.addColorStop(0, "rgba(10,11,17,.6)"); sh.addColorStop(0.09, "rgba(10,11,17,0)");
    sh.addColorStop(0.91, "rgba(10,11,17,0)"); sh.addColorStop(1, "rgba(10,11,17,.6)");
    g.fillStyle = sh; g.fillRect(0, 0, 256, 1024);

    // wet-film speckles that catch headlight
    for (let i = 0; i < 420; i++) {
      const a = 0.02 + Math.random() * 0.06;
      g.fillStyle = `rgba(${175 + ((Math.random() * 55) | 0)},${190 + ((Math.random() * 45) | 0)},255,${a})`;
      g.fillRect(Math.random() * 256, Math.random() * 1024, 1.6, 1.6);
    }
    // old skid arcs near the lane centres
    g.strokeStyle = "rgba(8,9,13,0.3)"; g.lineWidth = 7; g.lineCap = "round";
    for (let i = 0; i < 6; i++) {
      const cx = [64, 128, 192][i % 3] + (Math.random() - 0.5) * 22;
      let y = Math.random() * 700;
      g.beginPath();
      g.moveTo(cx + (Math.random() - 0.5) * 34, y);
      g.bezierCurveTo(cx + 42, y + 90, cx - 44, y + 210, cx + 18, y + 310);
      g.stroke();
    }

    const W = 256;
    // rumble-strip edge lines
    g.fillStyle = "#ddd8ca";
    for (let y = 0; y < 1024; y += 10) { g.fillRect(14, y, 4, 6); g.fillRect(W - 18, y, 4, 6); }
    // median double amber
    g.fillStyle = "#e0a24c";
    g.fillRect(W / 2 - 7, 0, 4, 1024);
    g.fillRect(W / 2 + 3, 0, 4, 1024);
    // dashed separators
    g.fillStyle = "#d9d5c8";
    for (let y = 0; y < 1024; y += 128) {
      g.fillRect(W * 0.25 - 2, y, 4, 64);
      g.fillRect(W * 0.75 - 2, y, 4, 64);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _buildRoad() {
    this.ROAD_LEN = 340; this.ROAD_SEG = 72;
    const geo = new THREE.BufferGeometry();
    const V = [], UV = [], IDX = [];
    for (let i = 0; i <= this.ROAD_SEG; i++) {
      const z = 24 - (i / this.ROAD_SEG) * this.ROAD_LEN;
      V.push(-9, 0, z, 9, 0, z);
      UV.push(0, (i / this.ROAD_SEG) * (this.ROAD_LEN / 42), 1, (i / this.ROAD_SEG) * (this.ROAD_LEN / 42));
      if (i < this.ROAD_SEG) {
        const a = i * 2;
        IDX.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    geo.setAttribute("position", new THREE.Float32BufferAttribute(V, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2));
    geo.setIndex(IDX);
    geo.computeVertexNormals();

    this.roadTex = this._roadTexture();
    this.roadMesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: this.roadTex }));
    this.roadMesh.frustumCulled = false;
    this.scene.add(this.roadMesh);
    this.anchorD = 10;
  }

  /* rolling terrain with vertex colour variation, flat near the road */
  _buildGround() {
    const geo = new THREE.PlaneGeometry(1700, 950, 56, 32);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    const colors = [];
    const cA = new THREE.Color("#587052"), cB = new THREE.Color("#465e47"),
          cC = new THREE.Color("#61705a"), tmp = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const flat = clamp((Math.abs(x + LANE_SHIFT) - 12) / 34, 0, 1);   // 0 at road, 1 far
      const h = (Math.sin(x * 0.021 + z * 0.017) * 1.2 +
                 Math.sin(x * 0.043 - z * 0.031) * 0.6 +
                 Math.sin(z * 0.008 + x * 0.005) * 2.0) * flat;
      p.setY(i, -0.24 + h);
      const n = 0.5 + 0.5 * Math.sin(x * 0.11 + 1.3) * Math.sin(z * 0.09);
      tmp.copy(cA).lerp(cB, n).lerp(cC, flat * 0.35);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    this.ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.ground.position.x = LANE_SHIFT;
    this.ground.frustumCulled = false;
    this.scene.add(this.ground);
    this.groundNight = new THREE.Color("#3a4262");
    this.groundDay = new THREE.Color("#ffffff");
  }

  /* ─────────────────────── scenery ─────────────────────── */
  /* polyhedron geos are non-indexed; cones/cylinders must match before merging */
  _pineGeo() {
    const tiers = [
      [2.1, 2.4, 1.4], [1.65, 2.1, 2.9], [1.15, 1.8, 4.3],
    ].map(([r, h, y]) => new THREE.ConeGeometry(r, h, 7).translate(0, y, 0).toNonIndexed());
    return mergeGeometries([...tiers, new THREE.CylinderGeometry(0.2, 0.28, 1.4, 5).translate(0, 0.7, 0).toNonIndexed()]);
  }
  _roundGeo() {
    const blobs = [
      [1.35, 3.1, 0], [1.0, 3.9, 0.7], [0.95, 3.6, -0.75], [0.85, 4.3, 0.15],
    ].map(([r, y, xo]) => new THREE.IcosahedronGeometry(r, 0).translate(xo, y, xo * 0.4));
    return mergeGeometries([...blobs, new THREE.CylinderGeometry(0.22, 0.3, 2.4, 5).translate(0, 1.2, 0).toNonIndexed()]);
  }
  _bushGeo() {
    return mergeGeometries([
      new THREE.IcosahedronGeometry(0.62, 0).translate(0, 0.4, 0),
      new THREE.IcosahedronGeometry(0.45, 0).translate(0.45, 0.3, 0.15),
      new THREE.IcosahedronGeometry(0.4, 0).translate(-0.4, 0.28, -0.1),
    ]);
  }
  _rockGeo() {
    return new THREE.DodecahedronGeometry(0.55, 0).scale(1.3, 0.75, 1).translate(0, 0.3, 0);
  }

  _buildScenery() {
    this.items = [];
    this.lamps = [];

    /* every grounded prop claims one slot in the shared blob-shadow pool */
    let shCount = 0;

    const canopyCols = ["#3f6b4a", "#48774f", "#39604a", "#567d46", "#4e7a52"].map(c => new THREE.Color(c));
    const rockCols = ["#6d6a78", "#7a7684", "#5f6270"].map(c => new THREE.Color(c));

    const mkInstanced = (geo, mat, defs, kind, pickCol) => {
      const im = new THREE.InstancedMesh(geo, mat, defs.length);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      defs.forEach((def, i) => {
        im.setColorAt(i, pickCol(def));
        this.items.push({ inst: kind, im, idx: i, ...def, shIdx: shCount++ });
      });
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.scene.add(im);
    };

    /* scatter definitions — base tiles along span, off = lateral metres */
    const scatter = (n, gapMin, gapVar, offMin, offMax, scMin, scVar, startD = 26) => {
      const out = []; let d = startD;
      for (let i = 0; i < n; i++) {
        d += gapMin + Math.random() * gapVar;
        out.push({ base: d, span: 920, off: (Math.random() > 0.5 ? 1 : -1) * (offMin + Math.random() * (offMax - offMin)),
                   sc: scMin + Math.random() * scVar, rot: Math.random() * 6.28 });
      }
      return out;
    };

    mkInstanced(this._pineGeo(), new THREE.MeshLambertMaterial({ flatShading: true }),
      scatter(46, 8, 12, 12, 30, 0.85, 1.5), "pine", () => canopyCols[(Math.random() * canopyCols.length) | 0]);
    mkInstanced(this._roundGeo(), new THREE.MeshLambertMaterial({ flatShading: true }),
      scatter(26, 12, 18, 13, 32, 0.8, 1.3, 40), "round", () => canopyCols[(Math.random() * canopyCols.length) | 0]);
    mkInstanced(this._bushGeo(), new THREE.MeshLambertMaterial({ flatShading: true }),
      scatter(42, 9, 14, 9.8, 14.3, 0.7, 1.1, 18), "bush",
      () => canopyCols[(Math.random() * canopyCols.length) | 0].clone().offsetHSL(0.02, 0.05, -0.04));
    mkInstanced(this._rockGeo(), new THREE.MeshLambertMaterial({ flatShading: true }),
      scatter(14, 30, 60, 10.5, 25, 0.6, 1.2, 55), "rock", () => rockCols[(Math.random() * rockCols.length) | 0]);

    /* street lamps — slimmer modern posts */
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x3a3f52, flatShading: true });
    const bulbGeo = new THREE.SphereGeometry(0.3, 8, 6);
    this.lampBulbMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
    const armGeo = new THREE.BoxGeometry(2.0, 0.1, 0.1);
    const poolTex = radialTex("255,205,130", false, 0.5);
    const poolGeo = new THREE.PlaneGeometry(9.5, 4.2).rotateX(-Math.PI / 2);
    for (let i = 0; i < 9; i++) {
      const grp = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 7.4, 6), poleMat);
      pole.position.y = 3.7;
      const arm = new THREE.Mesh(armGeo, poleMat); arm.position.set(-0.95, 7.3, 0);
      const bulb = new THREE.Mesh(bulbGeo, this.lampBulbMat); bulb.position.set(-1.85, 7.2, 0);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: poolTex, transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending,
      }));
      glow.scale.setScalar(5.5); glow.position.copy(bulb.position);
      const pool = new THREE.Mesh(poolGeo, new THREE.MeshBasicMaterial({
        map: poolTex, transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending,
      }));
      pool.scale.set(1, 1, 2.2); pool.position.set(-1.85, 0.06, 0.4);
      /* wide halation bloom */
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: poolTex, transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending,
      }));
      halo.scale.set(16, 9, 1); halo.position.set(-1.85, 6.8, 0);
      /* wet-asphalt reflection streak running toward the camera */
      const streak = new THREE.Mesh(
        new THREE.PlaneGeometry(2.2, 11).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending })
      );
      streak.scale.set(1.4, 1, 3.4); streak.position.set(-1.85, 0.04, 3.2);
      grp.add(pole, arm, bulb, glow, pool, halo, streak);
      grp.userData = { glow, pool, halo, streak };
      this.scene.add(grp);
      this.lamps.push(grp);
      this.items.push({ mesh: grp, kind: "lamp", base: 60 + i * 58, span: 524, off: 10.4, shIdx: shCount++ });
    }

    /* power lines sagging between consecutive lamp posts */
    this.wires = [];
    const wireMat = new THREE.LineBasicMaterial({ color: 0x11141f, transparent: true, opacity: 0.9 });
    for (let i = 0; i < 8; i++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(11 * 3), 3));
      const line = new THREE.Line(g, wireMat);
      line.frustumCulled = false;
      line.visible = false;
      this.scene.add(line);
      this.wires.push({ line, a: i, b: i + 1 });
    }

    /* guardrails — continuous, both sides */
    this.railMat = new THREE.MeshLambertMaterial({ color: RAIL_C[0].clone() });
    const railGeo = mergeGeometries([
      new THREE.BoxGeometry(0.07, 0.3, 7.7).translate(0, 0.72, 0),
      new THREE.BoxGeometry(0.09, 0.66, 0.09).translate(0, 0.36, -3.7),
      new THREE.BoxGeometry(0.09, 0.66, 0.09).translate(0, 0.36, 3.7),
    ]);
    for (const side of [-1, 1]) {
      const im = new THREE.InstancedMesh(railGeo, this.railMat, 92);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      for (let i = 0; i < 92; i++)
        this.items.push({ inst: "rail", im, idx: i, base: i * 7.85, span: 722, off: side * 10.1 });
      this.scene.add(im);
    }

    /* cat-eye reflectors along the line markings */
    this.studMat = new THREE.MeshBasicMaterial({ color: STUD_DAY.clone() });
    const studGeo = new THREE.SphereGeometry(0.07, 6, 4).scale(1, 0.55, 1);
    for (const lx of [-8.85, -4.5, 4.5, 8.85]) {
      const im = new THREE.InstancedMesh(studGeo, this.studMat, 54);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      for (let i = 0; i < 54; i++)
        this.items.push({ inst: "stud", im, idx: i, base: i * 13.4 + Math.abs(lx), span: 724, off: lx });
      this.scene.add(im);
    }

    /* delineator posts just outside the guardrail — whoosh past close */
    this.postMat = new THREE.MeshLambertMaterial({ color: 0xd8dbe2, flatShading: true });
    this.dotMat = new THREE.MeshBasicMaterial({ color: 0xff4438 });
    const postGeo = new THREE.BoxGeometry(0.09, 1.15, 0.09).translate(0, 0.57, 0);
    const dotGeo = new THREE.SphereGeometry(0.05, 6, 4).translate(0, 1.02, 0);
    for (const side of [-1, 1]) {
      const imP = new THREE.InstancedMesh(postGeo, this.postMat, 7);
      const imD = new THREE.InstancedMesh(dotGeo, this.dotMat, 7);
      imP.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      imD.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      imP.frustumCulled = imD.frustumCulled = false;
      for (let i = 0; i < 7; i++) {
        const base = i * 103 + (side > 0 ? 51 : 0);
        this.items.push({ inst: "wpost", im: imP, idx: i, base, span: 721, off: side * 10.95 });
        this.items.push({ inst: "wdot", im: imD, idx: i, base, span: 721, off: side * 10.95 });
      }
      this.scene.add(imP, imD);
    }

    /* ridge silhouettes — two parallax layers */
    this.ridgeMats = [];
    const mkRidge = (z, hMin, hMax, colPair, seed) => {
      const SEG = 64, W = 1400;
      const pos = [], idx = [];
      for (let i = 0; i <= SEG; i++) {
        const x = -W / 2 + (i / SEG) * W;
        const t = i / SEG;
        const h = hMin + (hMax - hMin) *
          (0.5 + 0.5 * Math.sin(t * 19 + seed) * 0.6 + 0.4 * Math.sin(t * 41 + seed * 2.7)) *
          (0.55 + 0.45 * Math.sin(t * 7.3 + seed * 1.3));
        pos.push(x, 0, 0, x, h, 0);
      }
      for (let i = 0; i < SEG; i++) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      const mat = new THREE.MeshBasicMaterial({ color: colPair[0].clone(), fog: false });
      const m = new THREE.Mesh(g, mat);
      m.position.set(LANE_SHIFT, 0, z);
      m.frustumCulled = false;
      this.scene.add(m);
      this.ridgeMats.push({ mat, pair: colPair });
    };
    mkRidge(-430, 26, 72, HILL_C, 1.7);
    mkRidge(-580, 60, 130, HILL_FAR, 4.2);

    /* painterly haze bands floating over the horizon */
    this.hazeMats = [];
    const mkHaze = (z, w, h, y, rgb) => {
      const mat = new THREE.MeshBasicMaterial({
        map: hazeTex(rgb), transparent: true, depthWrite: false,
        fog: false, opacity: 0.5, blending: THREE.AdditiveBlending,
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(LANE_SHIFT, y, z);
      m.frustumCulled = false;
      this.scene.add(m);
      this.hazeMats.push({ mat, base: 0.5 });
    };
    mkHaze(-470, 1500, 46, 26, "255,196,150");
    mkHaze(-590, 1600, 70, 48, "214,170,190");

    /* village lights scattered at the foot of the far ridge */
    const tlPos = [];
    for (let i = 0; i < 110; i++)
      tlPos.push((Math.random() - 0.5) * 920, 3 + Math.random() * 22, -415 - Math.random() * 40);
    const tlGeo = new THREE.BufferGeometry();
    tlGeo.setAttribute("position", new THREE.Float32BufferAttribute(tlPos, 3));
    this.townLights = new THREE.Points(tlGeo, new THREE.PointsMaterial({
      color: 0xffc98a, size: 2.4, sizeAttenuation: false, transparent: true,
      opacity: 0, fog: false, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.townLights.frustumCulled = false;
    this.scene.add(this.townLights);

    /* fireflies drifting near the verges */
    const ffPos = [], ffBase = [], ffPh = [];
    for (let i = 0; i < 64; i++) {
      const x = (8 + Math.random() * 14) * (Math.random() > 0.5 ? 1 : -1) + LANE_SHIFT;
      const y = 0.3 + Math.random() * 2.4, z = -165 + Math.random() * 175;
      ffPos.push(x, y, z); ffBase.push(x, y, z); ffPh.push(Math.random() * 6.28);
    }
    this._ffBase = ffBase; this._ffPh = ffPh;
    const ffGeo = new THREE.BufferGeometry();
    this._ffAttr = new THREE.Float32BufferAttribute(ffPos, 3);
    ffGeo.setAttribute("position", this._ffAttr);
    this.fireflies = new THREE.Points(ffGeo, new THREE.PointsMaterial({
      color: 0xffca70, size: 0.14, sizeAttenuation: true, transparent: true,
      opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.fireflies.frustumCulled = false;
    this.scene.add(this.fireflies);

    /* city skyline — appears at night */
    this.skylineMat = new THREE.MeshBasicMaterial({
      map: skylineTex(), transparent: true, depthWrite: false, fog: false, opacity: 0,
    });
    const skyline = new THREE.Mesh(new THREE.PlaneGeometry(760, 74), this.skylineMat);
    skyline.position.set(LANE_SHIFT, 30, -640);
    skyline.frustumCulled = false;
    this.scene.add(skyline);

    /* gantry signs */
    const signTexts = ["MIDNIGHT FM  89.1", "COASTLINE  NEXT EXIT", "KEEP DRIVING"];
    const gpostMat = new THREE.MeshLambertMaterial({ color: 0x49506a, flatShading: true });
    for (let i = 0; i < 3; i++) {
      const grp = new THREE.Group();
      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 6.6, 6), gpostMat);
      postL.position.set(-5.4, 3.3, 0);
      const postR = postL.clone(); postR.position.x = 5.4;
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(10.4, 2.6),
        new THREE.MeshBasicMaterial({ map: signTexture(signTexts[i]) })
      );
      board.position.y = 5.7;
      const back = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 2.8),
        new THREE.MeshLambertMaterial({ color: 0x2c3040 }));
      back.position.y = 5.7; back.rotation.y = Math.PI;
      grp.add(postL, postR, board, back);
      this.scene.add(grp);
      this.items.push({ mesh: grp, kind: "gantry", base: 240 + i * 380, span: 1140, off: 0, shIdx: shCount++ });
    }

    /* blob-shadow pool */
    const shadowGeo = new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2);
    this.shadowIM = new THREE.InstancedMesh(shadowGeo,
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2, depthWrite: false }),
      shCount);
    this.shadowIM.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadowIM.frustumCulled = false;
    this.shadowIM.renderOrder = 1;
    const hide = new THREE.Matrix4().compose(
      new THREE.Vector3(0, -50, 0), new THREE.Quaternion(), new THREE.Vector3(0.001, 0.001, 0.001));
    for (let i = 0; i < shCount; i++) this.shadowIM.setMatrixAt(i, hide);
    this.shadowIM.instanceMatrix.needsUpdate = true;
    this.scene.add(this.shadowIM);
  }

  /* ─────────────────────── traffic ─────────────────────── */
  _makeCar(bodyColor, oncoming = false) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshLambertMaterial({ color: bodyColor, flatShading: true });
    const glassMat = new THREE.MeshLambertMaterial({ color: 0x141b2b, flatShading: true });

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.5, 4.15), bodyMat);
    body.position.y = 0.52;
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.3, 0.9), bodyMat);
    nose.position.set(0, 0.38, 2.15);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.34, 0.7), bodyMat);
    boot.position.set(0, 0.42, -1.95);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.46, 2.1), glassMat);
    cabin.position.set(0, 1.0, -0.2);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.1, 1.7), bodyMat);
    roof.position.set(0, 1.27, -0.25);
    g.add(body, nose, boot, cabin, roof);

    const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 12);
    const wheelMat = new THREE.MeshLambertMaterial({ color: 0x0d0f16 });
    [[-0.82, 1.4], [0.82, 1.4], [-0.82, -1.42], [0.82, -1.42]].forEach(([x, z]) => {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.rotation.z = Math.PI / 2; w.position.set(x, 0.34, z);
      g.add(w);
    });

    const tailMat = new THREE.MeshBasicMaterial({ color: 0xff4438 });
    const tailGeo = new THREE.BoxGeometry(0.36, 0.11, 0.06);
    [[0.62], [-0.62]].forEach(([x]) => {
      const t = new THREE.Mesh(tailGeo, tailMat);
      t.position.set(oncoming ? x : -x, 0.62, oncoming ? 2.12 : -2.12);
      g.add(t);
    });

    [[0.62], [-0.62]].forEach(([x]) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: radialTex(oncoming ? "255,244,214" : "255,90,70"),
        transparent: true, depthWrite: false, opacity: 0.5, blending: THREE.AdditiveBlending,
      }));
      s.scale.setScalar(1.5); s.position.set(oncoming ? x : -x, 0.62, oncoming ? 2.18 : -2.18);
      g.add(s);
    });

    if (oncoming) {
      const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff2cf });
      const hlGeo = new THREE.BoxGeometry(0.5, 0.13, 0.06);
      [[0.55], [-0.55]].forEach(([x]) => {
        const h = new THREE.Mesh(hlGeo, hlMat); h.position.set(x, 0.46, 2.12); g.add(h);
        const hg = new THREE.Sprite(new THREE.SpriteMaterial({
          map: radialTex("255,240,205"), transparent: true, depthWrite: false,
          opacity: 0.7, blending: THREE.AdditiveBlending,
        }));
        hg.scale.set(2.6, 1.3, 1); hg.position.set(x, 0.46, 2.22);
        g.add(hg);
      });
    }

    // contact shadow
    const sh = new THREE.Mesh(
      new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false })
    );
    sh.scale.set(1.5, 1, 2.6); sh.position.y = 0.02; sh.renderOrder = 1;
    g.add(sh);
    return g;
  }

  _buildTraffic() {
    const colors = [0xc4554a, 0x4e7f96, 0xcfa14e];
    this.aheadCars = [];
    for (let i = 0; i < 3; i++) {
      const m = this._makeCar(colors[i]);
      this.scene.add(m);
      this.aheadCars.push({ mesh: m, d: 0, lane: i % 2 === 0 ? -6.75 : -2.25, speed: 22 + Math.random() * 8 });
      this._respawnAhead(this.aheadCars[i], 90 + i * 140);
    }
    this.oncoming = [];
    for (let i = 0; i < 3; i++) {
      const m = this._makeCar([0x51617a, 0x776a5a, 0x5d7a63][i], true);
      this.scene.add(m);
      this.oncoming.push({ mesh: m, d: 0, lane: i % 2 === 0 ? 2.25 : 6.75, speed: 26 + Math.random() * 9 });
      this._respawnOncoming(this.oncoming[i], 120 + i * 170);
    }
  }

  _respawnAhead(car, minGap = 90) {
    car.speed = 21 + Math.random() * 9;
    car.d = this.D + minGap + Math.random() * 220;
    car.lane = Math.random() > 0.5 ? -6.75 : -2.25;
    car.mesh.visible = true;
  }
  _respawnOncoming(car, minGap = 120) {
    car.d = this.D + minGap + Math.random() * 260;
    car.mesh.visible = true;
  }

  _buildHeadlights() {
    /* real illumination for props / traffic */
    this.headBeam = new THREE.SpotLight(0xffe7bf, 0, 80, 0.55, 0.8, 1.7);
    this.headBeam.position.set(0, 1.4, -1);
    this.headBeam.target.position.set(0, -0.4, -45);
    this.scene.add(this.headBeam, this.headBeam.target);

    /* warm pools of light on the tarmac ahead — what night drives
       actually look like from the driver's seat */
    const poolCanvas = document.createElement("canvas");
    poolCanvas.width = poolCanvas.height = 128;
    const g = poolCanvas.getContext("2d");
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, "rgba(255,225,175,0.9)");
    grad.addColorStop(0.45, "rgba(255,205,150,0.38)");
    grad.addColorStop(1, "rgba(255,190,130,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const poolTex = new THREE.CanvasTexture(poolCanvas);

    const mkPool = () => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(6.5, 17),
        new THREE.MeshBasicMaterial({
          map: poolTex, transparent: true, opacity: 0,
          blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
        })
      );
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 3;
      this.scene.add(m);
      return m;
    };
    this.poolNear = mkPool();   // close bright wash
    this.poolFar  = mkPool();   // longer reach down the road
    this.poolNear.scale.set(1.25, 1.6, 1);
    this.poolFar.scale.set(1.65, 2.5, 1);
  }

  _updateHeadlightPools(anchor, camX) {
    /* both pools live beyond the dash cut-line (~9 m) so they stay visible */
    const place = (pool, dist, spread) => {
      const x = curveX(anchor + dist) - curveX(anchor) - camX * spread;
      pool.position.set(x, 0.02, -dist);
    };
    place(this.poolNear, 14, 0.85);
    place(this.poolFar, 26, 0.55);
  }

  /* ─────────────────────── public api ──────────────────── */
  setSpeed(kmh) { this.speedMS = kmh / 3.6; }
  setCarX(x)    { this.carX = clamp(x, -3.8, 1.4); }
  get curveSlope() { return curveDX(this.D + this.anchorD); }
  get travelled() { return this.D; }
  setHeadlights(on) { this.headlights = on; }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /* ─────────────────────── frame update ────────────────── */
  update(dt, opts = {}) {
    const { steer = 0, engineRunning = false } = opts;
    this._elapsed += dt;
    this.D += this.speedMS * dt;

    const anchor = this.D + this.anchorD;
    const anchorCurve = curveX(anchor);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
    const P = new THREE.Vector3(), SCL = new THREE.Vector3();
    const QI = new THREE.Quaternion();

    /* road ribbon follows the curve */
    const posAttr = this.roadMesh.geometry.attributes.position;
    for (let i = 0; i <= this.ROAD_SEG; i++) {
      const z = 24 - (i / this.ROAD_SEG) * this.ROAD_LEN;
      const xShift = curveX(anchor - z) - anchorCurve - this.carX + LANE_SHIFT;
      posAttr.setX(i * 2, -9 + xShift);
      posAttr.setX(i * 2 + 1, 9 + xShift);
    }
    posAttr.needsUpdate = true;
    this.roadTex.offset.y = (this.D / 42) % 1;

    /* scenery — every item tiles deterministically from D, no mutation */
    for (const it of this.items) {
      const rel = ((it.base - this.D) % it.span + it.span) % it.span - 30;
      const dAbs = this.D + rel;
      const x = (it.off || 0) + curveX(dAbs) - anchorCurve - this.carX + LANE_SHIFT;
      const z = -rel;

      switch (it.inst ?? it.kind) {
        case "pine": case "round": case "bush": case "rock": {
          const sway = Math.sin(this._elapsed * 0.8 + it.rot * 5.3) * 0.013 * it.sc;
          E.set(sway, it.rot, Math.cos(this._elapsed * 0.63 + it.rot * 3.7) * 0.011);
          Q.setFromEuler(E);
          M.compose(P.set(x, 0, z), Q, SCL.set(it.sc, it.sc, it.sc));
          it.im.setMatrixAt(it.idx, M);
          break;
        }
        case "rail": {
          E.set(0, Math.atan2(curveDX(dAbs), 1), 0); Q.setFromEuler(E);
          M.compose(P.set(x, 0, z), Q, SCL.set(1, 1, 1));
          it.im.setMatrixAt(it.idx, M);
          break;
        }
        case "stud": case "wpost": case "wdot": {
          M.compose(P.set(x, it.inst === "stud" ? 0.02 : 0, z), QI, SCL.set(1, 1, 1));
          it.im.setMatrixAt(it.idx, M);
          break;
        }
        default: {
          if (!it.mesh) break;
          it.mesh.position.set(x, 0, z);
          it.mesh.rotation.y = Math.atan2(curveDX(dAbs), 1);
          if (it.kind === "gantry") it.mesh.visible = rel < 340;
          if (it.kind === "lamp") { it.mesh.userData.px = x; it.mesh.userData.pz = z; }
        }
      }

      /* blob shadow follows its prop */
      if (it.shIdx !== undefined) {
        const isVeg = it.inst !== undefined;
        const s = isVeg ? Math.max(1.1, it.sc * 1.5) : it.kind === "gantry" ? 5.2 : 1.1;
        M.compose(P.set(x, -0.205, z), QI, SCL.set(s, 1, s * (isVeg ? 0.85 : it.kind === "gantry" ? 0.35 : 1)));
        this.shadowIM.setMatrixAt(it.shIdx, M);
      }
    }
    this.shadowIM.instanceMatrix.needsUpdate = true;

    /* power lines sag between adjacent lamp posts */
    for (const w of this.wires) {
      const A = this.lamps[w.a]?.userData, B = this.lamps[w.b]?.userData;
      if (!A?.px || !B?.px) continue;
      const dx = B.px - A.px, dz = B.pz - A.pz, dist = Math.hypot(dx, dz);
      w.line.visible = dist > 20 && dist < 130 && B.pz < 6;
      if (!w.line.visible) continue;
      const attr = w.line.geometry.attributes.position;
      const sag = 1.5 + Math.sin(this._elapsed * 0.9 + w.a * 1.7) * 0.18;   // gentle wind
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        attr.setXYZ(k,
          A.px + dx * t,
          7.25 - Math.sin(Math.PI * t) * sag,
          A.pz + dz * t);
      }
      attr.needsUpdate = true;
    }

    /* lamp glow strength follows night */
    const lampGlow = this.night;
    for (const l of this.lamps) {
      l.userData.glow.material.opacity = lampGlow * 0.9;
      l.userData.pool.material.opacity = lampGlow * 0.55;
      l.userData.halo.material.opacity = lampGlow * 0.38;
      l.userData.streak.material.opacity = lampGlow * 0.3;
    }

    /* traffic */
    for (const car of this.aheadCars) {
      car.d += car.speed * dt;
      const rel = car.d - this.D;
      if (rel < -30) this._respawnAhead(car);
      if (rel > 420) { car.mesh.visible = false; car.d = this.D + 430; continue; }
      car.mesh.position.set(car.lane + curveX(car.d) - anchorCurve - this.carX + LANE_SHIFT, 0, -rel);
      car.mesh.rotation.y = Math.atan2(curveDX(car.d), 1);
      car.mesh.traverse(o => { if (o.isSprite) o.material.opacity = 0.35 + this.night * 0.45; });
    }
    for (const car of this.oncoming) {
      car.d -= car.speed * dt;
      const rel = car.d - this.D;
      if (rel < -18) this._respawnOncoming(car);
      car.mesh.position.set(car.lane + curveX(car.d) - anchorCurve - this.carX + LANE_SHIFT, 0, -rel);
      car.mesh.rotation.y = Math.PI - Math.atan2(curveDX(car.d), 1);
      car.mesh.traverse(o => { if (o.isSprite) o.material.opacity = 0.4 + this.night * 0.5; });
    }

    /* sky bodies + atmosphere */
    this._applyPalette();
    this.skyUni.sunDir.value.set(lerp(-0.34, 0.4, this.night), lerp(0.155, -0.12, this.night), -1).normalize();
    const sd = this.skyUni.sunDir.value;
    this.sunSpr.position.set(sd.x * 620, sd.y * 620, sd.z * 620);
    this.sunHaze.position.copy(this.sunSpr.position);
    this.sunSpr.material.opacity = clamp(1.05 - this.night * 1.25, 0, 1);
    this.sunHaze.material.opacity = 0.22 * clamp(1 - this.night * 1.4, 0, 1);
    this.moonSpr.material.opacity = clamp((this.night - 0.55) * 2.2, 0, 0.9);
    this.moonHalo.material.opacity = clamp((this.night - 0.5) * 2, 0, 0.4);
    for (const h of this.hazeMats) h.mat.opacity = h.base * (1 - this.night * 0.72);
    this.townLights.material.opacity = clamp((this.night - 0.3) * 1.6, 0, 0.85);
    this.clouds.forEach((grp) => {
      grp.position.x += dt * grp.userData.v;
      if (grp.position.x > 330) grp.position.x = -330;
      grp.children.forEach((s) => {
        s.material.color.copy(this.cloudDay).lerp(this.cloudNight, this.night);
        s.material.opacity = s.userData.o * (1 - this.night * 0.45);
      });
    });
    /* fireflies — drift and twinkle from dusk on */
    const ffN = clamp(this.night * 1.3 - 0.18, 0, 1);
    this.fireflies.material.opacity = ffN * (0.55 + 0.4 * Math.sin(this._elapsed * 2.1));
    if (ffN > 0.01) {
      const a = this._ffAttr, base = this._ffBase, ph = this._ffPh;
      for (let i = 0; i < ph.length; i++) {
        const j = i * 3, e = this._elapsed + ph[i];
        a.setXYZ(j,
          base[j] + Math.sin(e * 0.7) * 1.2,
          base[j + 1] + Math.sin(e * 1.3) * 0.45,
          base[j + 2] + Math.cos(e * 0.5) * 1.5);
      }
      a.needsUpdate = true;
    }
    /* occasional shooting star deep into the night */
    if (this._shootT < 0 && this.night > 0.75 && Math.random() < dt * 0.07) {
      this._shootT = 0;
      this.shoot.position.set(-260 + Math.random() * 300, 200 + Math.random() * 110, -480);
      this._shootVx = -300 - Math.random() * 160;
      this._shootVy = -120 - Math.random() * 60;
    }
    if (this._shootT >= 0) {
      this._shootT += dt;
      const life = 0.85;
      if (this._shootT > life) { this._shootT = -1; this.shoot.material.opacity = 0; }
      else {
        this.shoot.position.x += this._shootVx * dt;
        this.shoot.position.y += this._shootVy * dt;
        this.shoot.material.rotation = Math.atan2(this._shootVy, this._shootVx);
        this.shoot.material.opacity = Math.sin(Math.PI * this._shootT / life) * 0.9;
      }
    }
    this.birds.forEach((b) => {
      b.position.x += dt * b.userData.vx;
      if (b.position.x > 320) b.position.x = -320;
      b.position.y += Math.sin(this._elapsed * 2 + b.userData.ph) * dt * 1.5;
      b.scale.y = 2.2 * (0.72 + 0.28 * Math.abs(Math.sin(this._elapsed * 7 + b.userData.ph)));
      b.material.opacity = 0.7 * clamp(1 - this.night * 1.6, 0, 1);
    });

    /* headlights */
    const beamTarget = this.headlights ? 40 + this.night * 130 : 0;
    this.headBeam.intensity += (beamTarget - this.headBeam.intensity) * Math.min(dt * 6, 1);
    const poolOn = this.headlights ? (0.16 + this.night * 0.3) : 0;
    this.poolNear.material.opacity += (poolOn - this.poolNear.material.opacity) * Math.min(dt * 6, 1);
    this.poolFar.material.opacity += (poolOn * 0.75 - this.poolFar.material.opacity) * Math.min(dt * 6, 1);
    this.headBeam.position.x = this.carX * -0.2;
    this._updateHeadlightPools(anchor, this.carX);

    /* camera choreography — low-frequency drift + tiny engine tremor,
       all framerate-independent so nothing stutters */
    const spdN = clamp(this.speedMS / 28, 0, 1);
    const e = this._elapsed;
    const bobA = (engineRunning ? 0.0022 : 0.0008) + spdN * 0.007;
    const cx = curveX(anchor) - curveX(anchor + 30);
    this.camera.position.x = cx * 0.24 + Math.sin(e * 1.1) * 0.012 * spdN;
    this.camera.position.y = 1.16
      + Math.sin(e * 1.9) * bobA
      + Math.sin(e * 6.4) * bobA * 0.22
      + (engineRunning ? Math.sin(e * 34.7) * 0.0011 : 0);
    const yaw = steer * 0.05 + cx * 0.004 + this._mouse.x * 0.055;
    const pitch = -this._mouse.y * 0.03 + Math.sin(e * 0.9) * 0.0016;
    this.camera.rotation.set(pitch, yaw, steer * -0.015 + cx * 0.001, "YXZ");
    this.camera.fov = 66 + spdN * 5;
    this.camera.updateProjectionMatrix();

    this.renderer.render(this.scene, this.camera);
  }

  _applyPalette() {
    const n = this.night;
    this.skyUni.top.value.copy(SKY_TOP[0]).lerp(SKY_TOP[1], n);
    this.skyUni.mid.value.copy(SKY_MID[0]).lerp(SKY_MID[1], n);
    this.skyUni.hor.value.copy(SKY_HOR[0]).lerp(SKY_HOR[1], n);
    this.skyUni.night.value = n;
    this.skyUni.sunCol.value.copy(SUN_C[0]).lerp(SUN_C[1], n);
    this.scene.fog.color.copy(FOG_C[0]).lerp(FOG_C[1], n);
    this.scene.fog.near = lerp(70, 40, n);
    this.scene.fog.far = lerp(330, 235, n);
    this.ground.material.color.copy(this.groundDay).lerp(this.groundNight, n);
    this.hemi.intensity = lerp(1.0, 0.4, n);
    this.dir.intensity = lerp(1.4, 0.12, n);
    this.dir.color.copy(SUN_C[0]).lerp(new THREE.Color("#33406e"), n);
    this.fill.intensity = lerp(0.25, 0.42, n);
    this.stars.material.opacity = clamp((n - 0.45) * 2, 0, 0.9);
    this.railMat.color.copy(RAIL_C[0]).lerp(RAIL_C[1], n);
    this.studMat.color.copy(STUD_DAY).lerp(STUD_NGT, n);
    for (const r of this.ridgeMats) r.mat.color.copy(r.pair[0]).lerp(r.pair[1], n);
    this.skylineMat.opacity = clamp((n - 0.35) * 1.8, 0, 0.9);
  }
}

/* ── texture helpers ──────────────────────────────────────── */
function radialTex(rgb, crisp = false, soft = 1) {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const g = cv.getContext("2d");
  const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  if (crisp) {
    gr.addColorStop(0, `rgba(${rgb},1)`);
    gr.addColorStop(0.42, `rgba(${rgb},1)`);
    gr.addColorStop(0.5, `rgba(${rgb},0.35)`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
  } else {
    gr.addColorStop(0, `rgba(${rgb},${soft})`);
    gr.addColorStop(0.4, `rgba(${rgb},${soft * 0.35})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
  }
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function birdTex() {
  const cv = document.createElement("canvas");
  cv.width = 64; cv.height = 32;
  const g = cv.getContext("2d");
  g.strokeStyle = "rgba(20,22,30,0.9)";
  g.lineWidth = 4; g.lineCap = "round";
  g.beginPath(); g.moveTo(6, 20); g.quadraticCurveTo(20, 6, 32, 18); g.quadraticCurveTo(44, 6, 58, 20);
  g.stroke();
  return new THREE.CanvasTexture(cv);
}

function streakTex() {
  const cv = document.createElement("canvas");
  cv.width = 128; cv.height = 16;
  const g = cv.getContext("2d");
  const gr = g.createLinearGradient(0, 0, 128, 0);
  gr.addColorStop(0, "rgba(210,225,255,0)");
  gr.addColorStop(0.75, "rgba(220,232,255,0.55)");
  gr.addColorStop(0.97, "rgba(255,255,255,1)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 6, 128, 4);
  return new THREE.CanvasTexture(cv);
}

function hazeTex(rgb) {
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 64;
  const g = cv.getContext("2d");
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, `rgba(${rgb},0)`);
  gr.addColorStop(0.65, `rgba(${rgb},0.5)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 64);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function skylineTex() {
  const cv = document.createElement("canvas");
  cv.width = 1024; cv.height = 128;
  const g = cv.getContext("2d");
  let x = 0;
  while (x < 1024) {
    const w = 24 + Math.random() * 46, h = 30 + Math.random() * 88;
    g.fillStyle = "#0b101f";
    g.fillRect(x, 128 - h, w, h);
    if (Math.random() > 0.7) g.fillRect(x + w / 2 - 1, 128 - h - 10, 2, 10); // antenna
    g.fillStyle = "#ffc98a";
    for (let wy = 128 - h + 6; wy < 122; wy += 9)
      for (let wx = x + 4; wx < x + w - 5; wx += 8)
        if (Math.random() > 0.55) g.fillRect(wx, wy, 3, 4);
    x += w + 4 + Math.random() * 10;
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function signTexture(text) {
  const cv = document.createElement("canvas");
  cv.width = 512; cv.height = 128;
  const g = cv.getContext("2d");
  g.fillStyle = "#175138";
  g.beginPath(); g.roundRect(4, 4, 504, 120, 14); g.fill();
  g.strokeStyle = "#dfe8e2"; g.lineWidth = 3; g.stroke();
  g.fillStyle = "#ecf3ee";
  g.font = "700 44px 'Space Grotesk', sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, 256, 68);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
