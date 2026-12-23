/* Generated geometric cover art for each radio track.
   Flat illustrated style — one motif family, hue-shifted per track. */

const svg = (hue, body) => `
<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="sky${hue}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="hsl(${hue} 42% 16%)"/>
      <stop offset="1" stop-color="hsl(${(hue + 40) % 360} 55% 34%)"/>
    </linearGradient>
    <clipPath id="cp${hue}"><rect width="120" height="120"/></clipPath>
  </defs>
  <g clip-path="url(#cp${hue})">
    <rect width="120" height="120" fill="url(#sky${hue})"/>
    ${body(hue)}
    <rect width="120" height="120" fill="hsl(${hue} 60% 4% / .18)"/>
  </g>
</svg>`;

export const ART = [

  // 1 · Neon Coastline — low sun over water lines
  svg(32, () => `
    <circle cx="60" cy="52" r="26" fill="hsl(38 90% 62%)"/>
    <g fill="hsl(32 42% 16%)">${[0, 5, 10].map((y, i) =>
      `<rect x="${30 - i * 4}" y="${44 + y}" width="${60 + i * 8}" height="${2.6 + i * 0.7}"/>`).join("")}
    </rect></g>
    <path d="M0 84 L38 70 L74 86 L120 72 L120 120 L0 120 Z" fill="hsl(258 34% 20%)"/>
    <path d="M0 96 L48 88 L92 100 L120 94 L120 120 L0 120 Z" fill="hsl(258 40% 13%)"/>
    <rect y="106" width="120" height="14" fill="hsl(258 45% 9%)"/>
  `),

  // 2 · Chrome Sunset — banded sun + horizon grid
  svg(200, () => `
    <circle cx="60" cy="50" r="30" fill="hsl(196 85% 58%)"/>
    <g stroke="hsl(200 42% 15%)" stroke-width="4">
      <line x1="28" y1="46" x2="92" y2="46"/><line x1="24" y1="56" x2="96" y2="56"/>
      <line x1="22" y1="66" x2="98" y2="66"/>
    </g>
    <rect y="80" width="120" height="3" fill="hsl(196 80% 62% / .8)"/>
    ${[0, 1, 2, 3].map((i) => `<path d="M60 ${82} L${-40 + i * 53} 120 M60 ${82} L${160 - i * 53} 120"
        stroke="hsl(196 70% 50% / .35)" stroke-width="1.4"/>`).join("")}
    <rect y="80" width="120" height="40" fill="hsl(210 45% 10%)"/>
  `),

  // 3 · Night Circuit — chequer flag sun
  svg(168, () => `
    <circle cx="60" cy="48" r="27" fill="hsl(165 75% 55%)"/>
    <g fill="hsl(170 45% 12%)">
      ${[0, 1, 2].map((r) => [0, 1].map((c) =>
        ((r + c) % 2 ? "" : `<rect x="${33 + c * 27}" y="${21 + r * 18}" width="27" height="18"/>`)
      ).join("")).join("")}
    </g>
    <path d="M0 78 h120 v6 H0z M0 92 h120 v4 H0z M0 104 h120 v2.5 H0z" fill="hsl(165 60% 45% / .5)"/>
    <rect y="110" width="120" height="10" fill="hsl(190 40% 8%)"/>
  `),

  // 4 · Static Love — moon and static bars
  svg(330, () => `
    <circle cx="76" cy="42" r="17" fill="hsl(340 70% 68%)"/>
    <circle cx="83" cy="36" r="15" fill="hsl(330 40% 22%)"/>
    <g fill="hsl(340 65% 60% / .55)">
      ${Array.from({ length: 9 }, (_, i) =>
        `<rect x="12" y="${64 + i * 6}" width="${Math.max(6, Math.round(96 * Math.abs(Math.sin(i * 1.7)))) }" height="2"/>`).join("")}
    </g>
    <path d="M0 104 L120 98 L120 120 L0 120 Z" fill="hsl(300 35% 12%)"/>
  `),

  // 5 · Overpass '84 — highway overpass silhouette
  svg(12, () => `
    <circle cx="44" cy="44" r="24" fill="hsl(18 95% 60%)"/>
    <rect x="0" y="66" width="120" height="7" fill="hsl(220 30% 14%)"/>
    <path d="M14 73 v34 M106 73 v34" stroke="hsl(220 30% 14%)" stroke-width="6"/>
    <rect y="66" width="120" height="3" fill="hsl(18 90% 62% / .7)"/>
    <path d="M0 92 L120 86 L120 120 L0 120 Z" fill="hsl(250 40% 11%)"/>
    <path d="M52 120 L58 73 L64 73 L74 120 Z" fill="hsl(250 45% 7%)"/>
  `),
];
