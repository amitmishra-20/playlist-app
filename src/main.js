/* MIDNIGHT FM — orchestration
   Owns the state machine (off → starting → run → stopping),
   fake drivetrain physics, steering, dash instruments, and all UI. */

import "@fontsource/saira-condensed/400.css";
import "@fontsource/saira-condensed/600.css";
import "@fontsource/saira-condensed/700.css";
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/700.css";
import "./style.css";

import gsap from "gsap";
import * as THREE from "three";
import { CarAudio } from "./audio.js";
import { MusicPlayer, trackArt } from "./music.js";
import { World } from "./world.js";

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

const audio = new CarAudio();
let player = null;
const world = new World($("#scene"));
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* the drive is a night drive — headlights on from the first frame */
world.night = 1;
world.setHeadlights(true);

/* ════════════════ dial construction ════════════════ */
function polar(r, deg) {
  const rad = (deg * Math.PI) / 180;
  return [100 + r * Math.sin(rad), 100 - r * Math.cos(rad)];
}
function arcPath(r, a0, a1) {
  const [x0, y0] = polar(r, a0);
  const [x1, y1] = polar(r, a1);
  return `M ${x0} ${y0} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}

function buildDial(svg, { max, major, labelEvery, redFrom }) {
  const degOf = (v) => -120 + (v / max) * 240;
  let s = "";
  // minor + major ticks
  for (let v = 0; v <= max; v += major / 2) {
    const maj = v % major === 0;
    const [x0, y0] = polar(maj ? 78 : 83, degOf(v));
    const [x1, y1] = polar(88, degOf(v));
    const red = redFrom != null && v >= redFrom;
    s += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="${
      red ? "#e05545" : maj ? "#e8e4da" : "#5d6377"
    }" stroke-width="${maj ? 2.4 : 1.2}" stroke-linecap="round"/>`;
  }
  // labels
  for (let v = 0; v <= max; v += labelEvery ?? major) {
    const [x, y] = polar(64, degOf(v));
    s += `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central"
      font-family="'Space Grotesk',sans-serif" font-weight="500"
      font-size="13" fill="#e8caa0">${v}</text>`;
  }
  if (redFrom != null)
    s += `<path d="${arcPath(72.5, degOf(redFrom), degOf(max))}" stroke="#e05545"
      stroke-width="5" fill="none" opacity="0.85"/>`;

  svg.innerHTML = `<g>${s}</g>
    <g data-needle style="transform-box:fill-box">
      <path d="M100 26 L103.4 104 L96.6 104 Z" fill="#ffb454"/>
      <path d="M100 26 L101.5 70 L98.5 70 Z" fill="#ffe2b0"/>
    </g>
    <circle cx="100" cy="100" r="11.5" fill="#141726" stroke="#39405c" stroke-width="2"/>
    <circle cx="100" cy="100" r="3.2" fill="#ffb454"/>`;
  svg.dataset.max = max;
  return svg.querySelector("[data-needle]");
}

const needleTach = buildDial($('.dial[data-dial="tach"]'), { max: 8, major: 1, labelEvery: 1, redFrom: 6.5 });
const needleSpd = buildDial($('.dial[data-dial="speedo"]'), { max: 220, major: 20, labelEvery: 40 });

function setNeedle(el, value, max) {
  el.setAttribute("transform", `rotate(${-120 + clamp(value / max, -0.02, 1.02) * 240} 100 100)`);
}

/* mini gauges */
function buildMini(svg, ticks) {
  let s = `<path d="M6 30 A24 24 0 0 1 54 30" stroke="#39405c" stroke-width="2.5" fill="none"/>`;
  for (const t of ticks) {
    const rad = ((t.a - 90) * Math.PI) / 180;
    const x0 = 30 + Math.cos(rad) * 19, y0 = 30 + Math.sin(rad) * 19;
    const x1 = 30 + Math.cos(rad) * 24, y1 = 30 + Math.sin(rad) * 24;
    s += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="#8b90a3" stroke-width="2"/>`;
    if (t.l != null) {
      const xt = 30 + Math.cos(rad) * 12, yt = 30 + Math.sin(rad) * 12;
      s += `<text x="${xt}" y="${yt}" text-anchor="middle" dominant-baseline="central"
        font-size="7.5" font-family="'Space Grotesk',sans-serif" font-weight="500" fill="#e8caa0">${t.l}</text>`;
    }
  }
  s += `<g data-ndl><line x1="30" y1="30" x2="30" y2="11" stroke="#ffb454" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="30" cy="30" r="3" fill="#1b1e2c" stroke="#4a5068"/></g>`;
  svg.innerHTML = s;
  return svg.querySelector("[data-ndl]");
}
const nFuel = buildMini($("#gFuel svg"), [{ a: 0, l: "E" }, { a: 45 }, { a: 90, l: "F" }]);
const nTemp = buildMini($("#gTemp svg"), [{ a: 0, l: "C" }, { a: 45 }, { a: 90, l: "H" }]);
function setMini(el, frac) {
  el.setAttribute("transform", `rotate(${-90 + clamp(frac, 0, 1) * 180} 30 30)`);
}

/* EQ bars */
const eqEl = $("#huEq");
for (let i = 0; i < 14; i++) eqEl.appendChild(document.createElement("i"));
const eqBars = [...eqEl.children];
const freqData = new Uint8Array(32);

/* ════════════════ state ════════════════ */
const S = {
  engineState: "off",       // off | starting | run | stopping
  speed: 0, rpm: 0, throttle: 0,
  gear: "P",
  km: 42137 + Math.floor(Math.random() * 800),
  fuel: 0.62,
  wheelAngle: 0, holdingWheel: false,
  carX: 0,
  night: 1,                    // the whole drive happens at night
  dispRpm: 0, dispSpd: 0,      // smoothed instrument values
  fan: 0.3, volume: 0.72,
  lightsManual: true, lightsAutoDone: true,   // headlights on from the start
  hazards: false,
  musicAutoPaused: false,
};

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/* hint toast */
let hintTimer;
function hint(msg, ms = 4200) {
  const el = $("#hint");
  el.textContent = msg;
  el.classList.add("is-show");
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => el.classList.remove("is-show"), ms);
}

/* telltales helper */
const tt = (name, on) => $(`.tt-${name}`).classList.toggle("is-lit", on);

/* gearbox display */
function setGear(g) {
  S.gear = g;
  document.querySelectorAll(".gearbox span").forEach((el) =>
    el.classList.toggle("is-active", el.dataset.gear === g));
}

/* ════════════════ music ui ════════════════ */
function renderTrack() {
  if (!player) return;
  const t = player.track;
  $("#huTitle").textContent = t.title;
  $("#huArtist").textContent = t.artist;
  $("#huArt").innerHTML = trackArt(player.idx);
  $("#tDur").textContent = fmtTime(player.durationSec);
  gsap.fromTo(".hu-screen", { opacity: 0.35 }, { opacity: 1, duration: 0.45 });
}
function refreshPlayBtn() {
  document.body.dataset.music = player?.playing ? "playing" : "paused";
}

/* ════════════════ engine sequence ════════════════ */
function startEngine() {
  S.engineState = "starting";
  S.runT = 0;
  document.body.dataset.engine = "starting";
  audio.init(); audio.resume();
  audio.starter();
  tt("belt", true); tt("engine", true); tt("oil", true); tt("batt", true);

  // ignition sweep
  gsap.timeline()
    .to([{ v: 8 }, {}], {
      duration: 0.42, ease: "power2.in",
      onUpdate: function () { setNeedle(needleTach, this.targets()[0].v, 8); setNeedle(needleSpd, this.targets()[0].v * 27.5, 220); },
    })
    .to({ v: 8 }, {
      v: 0, duration: 0.55, ease: "power2.out",
      onUpdate: function () { setNeedle(needleTach, this.targets()[0].v, 8); setNeedle(needleSpd, 0, 220); },
    });

  setTimeout(() => {
    S.engineState = "run";
    document.body.dataset.engine = "run";
    audio.engineOn();
    audio.setRPM(800, 0);
    audio.roadOn();
    tt("oil", false); 
    setTimeout(() => tt("engine", false), 700);

    setTimeout(() => { setGear("D"); audio.thunk(); }, 1100);
    setTimeout(() => tt("belt", false), 2600);   // driver buckled up

    if (!player.playing && !S.musicAutoPaused) player.play();
    refreshPlayBtn();
    hint("Radio's on — drag the wheel, honk the hub.");
  }, 950);
}

function stopEngine() {
  S.engineState = "stopping";
  document.body.dataset.engine = "stopping";
  audio.ignitionCut();
  audio.engineOff(1.6);
  audio.roadOff(2.4);
  tt("batt", true); tt("belt", true);
  setGear("N");

  setTimeout(() => {
    S.engineState = "off";
    document.body.dataset.engine = "off";
    setGear("P");
    hint("Engine off — the radio keeps playing.", 3200);
  }, 900);
}

$("#btnEngine").addEventListener("click", () => {
  audio.init();
  if (S.engineState === "off") startEngine();
  else if (S.engineState === "run") stopEngine();
});

/* ════════════════ steering wheel ════════════════ */
const wheelWrap = $("#wheelWrap");
let lastPX = 0;

wheelWrap.addEventListener("pointerdown", (e) => {
  if (e.target.closest("#hornPad")) {
    audio.horn();
    gsap.fromTo("#hornPad", { scale: 0.94 }, { scale: 1, duration: 0.35, ease: "elastic.out(1,0.45)", transformOrigin: "200px 200px" });
    return;
  }
  S.holdingWheel = true;
  lastPX = e.clientX;
  wheelWrap.setPointerCapture(e.pointerId);
});
wheelWrap.addEventListener("pointermove", (e) => {
  if (!S.holdingWheel) return;
  const dx = e.clientX - lastPX;
  lastPX = e.clientX;
  S.wheelAngle = clamp(S.wheelAngle + dx * 0.55, -140, 140);
});
addEventListener("pointerup", () => (S.holdingWheel = false));

/* ════════════════ head unit controls ════════════════ */
function initPlayer() {
  player = new MusicPlayer(audio);
  renderTrack();
  player.ontrackchange = () => { renderTrack(); refreshPlayBtn(); };
}

$("#btnPlay").addEventListener("click", () => {
  if (!player) return;
  audio.resume();
  player.toggle();
  S.musicAutoPaused = !player.playing;   // manual pause suppresses auto-start
  audio.click(player.playing);
  refreshPlayBtn();
});
$("#btnNext").addEventListener("click", () => { player?.next(); audio.click(true); renderTrack(); refreshPlayBtn(); });
$("#btnPrev").addEventListener("click", () => { player?.prev(); audio.click(true); renderTrack(); refreshPlayBtn(); });

$("#huBar").addEventListener("pointerdown", (e) => {
  if (!player) return;
  const r = e.currentTarget.getBoundingClientRect();
  player.seek(clamp((e.clientX - r.left) / r.width, 0, 0.999));
});

/* rotary knobs — drag vertically */
function makeKnob(el, { get, set, steps, onChange }) {
  let active = false, startY = 0, startV = 0;
  el.addEventListener("pointerdown", (e) => {
    active = true; startY = e.clientY; startV = get();
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener("pointermove", (e) => {
    if (!active) return;
    const dv = ((startY - e.clientY) / 140) * (steps || 1);
    set(startV + dv);
    onChange?.();
  });
  addEventListener("pointerup", () => (active = false));
}

makeKnob($("#knobVol"), {
  get: () => S.volume * 100, steps: 100,
  set: (v) => {
    S.volume = clamp(v, 0, 100) / 100;
    $("#volRead").textContent = Math.round(S.volume * 100);
    player?.setVolume(S.volume);
  },
  onChange: () => {
    $(".knob-vol .knob-dot").style.transform =
      `rotate(${-135 + S.volume * 270}deg)`;
  },
});
$(".knob-vol .knob-dot").style.transform = `rotate(${-135 + S.volume * 270}deg)`;

makeKnob($("#knobFan"), {
  get: () => S.fan * 10, steps: 10,
  set: (v) => {
    S.fan = clamp(Math.round(v), 0, 10) / 10;
    $("#fanRead").textContent = Math.round(S.fan * 10);
    audio.setFan(S.fan);
  },
  onChange: () => {
    $(".knob-fan .knob-dot").style.transform =
      `rotate(${-135 + S.fan * 270}deg)`;
  },
});
$(".knob-fan .knob-dot").style.transform = `rotate(${-135 + S.fan * 270}deg)`;

/* lights & hazards */
function setLights(on, manual = true) {
  if (manual) S.lightsManual = true;
  document.body.dataset.lights = on ? "on" : "off";
  $("#btnLights").classList.toggle("is-on", on);
  world.setHeadlights(on);
  if (audio.ready) on ? audio.thunk() : audio.click();
}
$("#btnLights").addEventListener("click", () =>
  setLights(document.body.dataset.lights !== "on"));

setInterval(() => {   // hazard blinker
  if (!S.hazards) return;
  const on = document.body.classList.toggle("hazard-phase");
  document.documentElement.style.setProperty("--hz", on ? "1" : "0");
  audio.click(on);
}, 420);
$("#btnHazards").addEventListener("click", () => {
  S.hazards = !S.hazards;
  $("#btnHazards").classList.toggle("is-on", S.hazards);
  audio.click();
});

/* ════════════════ boot ════════════════ */
audio.init();          // context starts suspended until first gesture
initPlayer();
setTimeout(() => hint("Press ENGINE START·STOP", 6500), 900);

/* radio presets */
document.querySelectorAll(".hu-presets button").forEach((b) =>
  b.addEventListener("click", () => {
    const i = +b.dataset.preset;
    audio.resume();
    player.playIndex(i);
    if (!player.playing) { player.play(); S.musicAutoPaused = false; }
    audio.click(true);
    renderTrack();
    refreshPlayBtn();
  }));

/* ════════════════ main loop ════════════════ */
const clock = new THREE.Clock();
let lastOdo = "", lastSpd = -1, lastClock = "", lastRpmTxt = "";
let flareOn = false;
let lastSteerVar = null;

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.066);
  const t = clock.elapsedTime;
  const running = S.engineState === "run";

  /* ── drivetrain ── */
  let target = 0;
  if (running) {
    S.runT = (S.runT ?? 0) + dt;                    // sim-time since start
    const cruise = 96 + Math.sin(t * 0.21) * 3;
    target = S.runT < 1.4 ? 0 : cruise;
  }
  const rate = running ? 0.35 : 0.5;
  S.speed += (target - S.speed) * Math.min(dt * rate, 1);
  S.throttle = running ? clamp((target - S.speed) / 20, 0.08, 1) : 0;

  /* rpm through fake gearbox */
  let rpm = 0;
  if (running) {
    if (S.speed < 2.5) rpm = 790 + Math.sin(t * 11) * 40 + S.throttle * 150;
    else {
      const tops = [18, 38, 62, 92, 132];
      let g = tops.findIndex((tp) => S.speed < tp);
      if (g === -1) g = 4;
      const low = g === 0 ? 0 : tops[g - 1];
      rpm = 850 + ((S.speed - low) / (tops[g] - low)) * 4950;
    }
  } else if (S.engineState === "stopping") {
    rpm = lerp(rpm, 0, dt * 3);
  }
  S.rpm = running ? rpm : lerp(S.rpm, rpm, Math.min(dt * 4, 1));

  /* ── steering ── */
  const bias = clamp(world.curveSlope * 2400, -65, 65);   // auto-centre into curves
  if (!S.holdingWheel) S.wheelAngle += (bias - S.wheelAngle) * Math.min(dt * 2.4, 1);
  const steer = S.wheelAngle / 135;

  if (Math.abs(S.speed) > 0.5) {
    S.carX += steer * world.speedMS * dt * 0.16;
    const lim = 3.4;
    if (Math.abs(S.carX) > lim) S.carX -= Math.sign(S.carX) * Math.abs(S.carX - lim) * dt * 4;
  }
  world.setCarX(S.carX);
  $("#wheelRot").setAttribute("transform", `rotate(${S.wheelAngle.toFixed(1)} 200 200)`);

  /* ── night is permanent ── */
  world.night = S.night;

  /* steering → windshield streak drift (cheap var write only on change) */
  const steerDeg = Math.round(S.wheelAngle * 2) / 2;
  if (steerDeg !== lastSteerVar) {
    lastSteerVar = steerDeg;
    document.documentElement.style.setProperty("--steerN", steerDeg);
  }

  /* ── push to world + audio ── */
  world.setSpeed(S.speed);
  world.update(dt, { rpm: S.rpm, engineRunning: S.engineState === "run" || S.engineState === "starting", steer, reduced });
  audio.setSpeed(S.speed);
  audio.setRPM(S.rpm, S.throttle);

  /* ── instruments — display values are critically damped so needles
        glide instead of twitching with raw sim noise; during the
        ignition sweep the gsap tween owns the tach, so we stand down ── */
  const kR = Math.min(dt * 3.2, 1), kS = Math.min(dt * 2.8, 1);
  S.dispRpm += (S.rpm - S.dispRpm) * kR;
  S.dispSpd += (S.speed - S.dispSpd) * kS;

  const spdI = Math.round(S.dispSpd);
  if (spdI !== lastSpd) {
    lastSpd = spdI;
    $("#spdNum").textContent = spdI;
  }
  const rpmTxt = (Math.round(S.dispRpm / 100) / 10).toFixed(1);
  if (rpmTxt !== lastRpmTxt) { lastRpmTxt = rpmTxt; $("#rpmNum").textContent = rpmTxt; }
  if (S.engineState !== "starting" && S.engineState !== "stopping") {
    setNeedle(needleTach, S.dispRpm / 1000, 8);
    setNeedle(needleSpd, S.dispSpd, 220);
  }

  S.km += (S.speed / 3600) * dt;
  S.fuel = Math.max(0, S.fuel - (S.speed / 3600) * dt * 0.000115);
  const odoStr = String(Math.floor(S.km)).padStart(6, "0");
  if (odoStr !== lastOdo) { lastOdo = odoStr; $("#odometer").textContent = odoStr; }
  setMini(nFuel, S.fuel);
  setMini(nTemp, 0.14 + Math.min(S.speed / 130, 1) * 0.32);

  /* clock */
  const now = new Date();
  const ck = `${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`;
  if (ck !== lastClock) { lastClock = ck; $("#huClock").textContent = ck; }

  /* music readout + EQ */
  if (player) {
    if (player.playing) {
      $("#tCur").textContent = fmtTime(player.elapsedSec);
      $("#huBarFill").style.width = `${player.position * 100}%`;
      document.querySelector(".hu-bar-knob").style.left = `${player.position * 100}%`;
      player.analyser.getByteFrequencyData(freqData);
      for (let i = 0; i < eqBars.length; i++) {
        const v = freqData[1 + i] / 255;
        eqBars[i].style.height = `${clamp(v * 130, 6, 100)}%`;
      }
    } else {
      eqBars.forEach((b) => (b.style.height = "6%"));
    }
  }

  /* rearview mirror flare when someone tailgates at night */
  if (S.night > 0.5 && !flareOn && Math.random() < dt * 0.06) triggerFlare();
}

function triggerFlare() {
  flareOn = true;
  $(".mirror-flare").classList.add("is-on");
  setTimeout(() => { $(".mirror-flare").classList.remove("is-on"); flareOn = false; }, 1600);
}

/* test hook */
window.__mfm = { S, world, audio, get player() { return player; } };

frame();
