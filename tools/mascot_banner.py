"""Draw the Burner README banner: Cinder, a disposable cloud computer with one big eye.

Each 10 s cycle Cinder swallows a take-home repo, catches it sneaking a (bait) key out,
watches the egress wall bounce it, self-destructs in a puff, respawns fresh and says one
of eight quips. All eight play over 80 s. Pure SVG + SMIL: no JS, no web fonts.

usage: python3 tools/mascot_banner.py assets/cinder.svg
"""
import sys

W, H = 768, 200
GROUND = 178
CX = 380                     # Cinder's centre x
CYCLE_S = 10
DUR = f"{CYCLE_S}s"

INK = "#1b2436"
YEL, YEL_D, YEL_L = "#ffcf3f", "#f0a91c", "#ffe58a"
SLATE, SLATE_D = "#2b3446", "#11161f"
BASE, BASE_D = "#5a6b82", "#3c4a5e"
TEAL, TEAL_D, TEAL_L = "#22d3bb", "#139e8c", "#8cf3e4"
RED = "#e5372b"
ROUND = "ui-rounded, 'SF Pro Rounded', system-ui, sans-serif"
MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"

# cycle timeline (fractions of one cycle)
T_DROP0, T_DROP1 = 0.06, 0.18     # repo falls into Cinder's head
T_KEY0, T_HIT = 0.30, 0.40        # bait key sneaks out, hits the wall
T_ALARM0, T_ALARM1 = 0.34, 0.60   # antenna red, eye narrows
T_BOOM, T_GONE = 0.62, 0.66       # self-destruct
T_BACK = 0.72                     # respawn
TALK_FROM, TALK_TO = 0.76, 0.985

QUIPS = [
    ["Opened it.", "Not on your laptop."],
    ["Nice try.", "Those keys were bait."],
    ["Egress said no."],
    ["New computer,", "who dis?"],
    ["I burn so your", "~/.ssh doesn't."],
    ["Take-home?", "More like take-nothing."],
    ["npm install? Go on.", "I'm disposable."],
    ["Burn me.", "There's another."],
]
BEGIN = f"-{TALK_FROM * CYCLE_S + 0.2:.2f}s"   # first quip already on screen at load


def kts(ts):
    return ";".join(f"{t:.3f}" for t in ts)


def anim(attr, vals, ts, discrete=False, extra=""):
    cm = ' calcMode="discrete"' if discrete else ""
    return (f'<animate attributeName="{attr}" values="{";".join(map(str, vals))}" keyTimes="{kts(ts)}"{cm} '
            f'dur="{DUR}" begin="{BEGIN}" repeatCount="indefinite"{extra}/>')


def tanim(kind, vals, ts, spline=False):
    sp = ""
    if spline:
        sp = ' calcMode="spline" keySplines="' + ";".join(["0.45 0 0.55 1"] * (len(ts) - 1)) + '"'
    return (f'<animateTransform attributeName="transform" type="{kind}" values="{";".join(vals)}" keyTimes="{kts(ts)}"{sp} '
            f'dur="{DUR}" begin="{BEGIN}" repeatCount="indefinite"/>')


def vis(ranges):
    pts = sorted({0.0, 1.0, *[x for r in ranges for x in r]})
    vals = ["1" if any(a <= p < b for a, b in ranges) else "0" for p in pts]
    return anim("opacity", vals, pts, discrete=True)


def repo_cube():
    return (f'<rect x="-13" y="-13" width="26" height="26" rx="4" fill="url(#teal)" stroke="{INK}" stroke-width="2.5"/>'
            f'<path d="M-8 -9 h12" stroke="{TEAL_L}" stroke-width="2.5" stroke-linecap="round"/>'
            f'<text x="0" y="5" text-anchor="middle" font-family="{MONO}" font-weight="800" font-size="12" fill="{INK}" opacity=".6">{{}}</text>')


def key():
    return (f'<circle cx="-8" cy="0" r="6.5" fill="{RED}" stroke="{INK}" stroke-width="2.2"/>'
            f'<circle cx="-8" cy="0" r="2" fill="#fff"/>'
            f'<path d="M-2 -2.5 H12 V2.5 H9 V6 H6 V2.5 H-2 Z" fill="{RED}" stroke="{INK}" stroke-width="2" stroke-linejoin="round"/>')


def bubbles():
    n, total = len(QUIPS), f"{CYCLE_S * len(QUIPS)}s"
    out = []
    for i, lines in enumerate(QUIPS):
        h = 22 + 22 * len(lines)
        y0 = 100 - h
        txt = "".join(f'<text x="166" y="{y0 + 30 + 22 * k}" text-anchor="middle">{line}</text>'
                      for k, line in enumerate(lines))
        a, b = (i + TALK_FROM) / n, (i + TALK_TO) / n
        f = 0.15 / (CYCLE_S * n)
        kt = [0, a, a + f, b - f, b, 1]
        out.append(
            f'<g opacity="0"><animate attributeName="opacity" values="0;0;1;1;0;0" '
            f'keyTimes="{";".join(f"{k:.5f}" for k in kt)}" dur="{total}" begin="{BEGIN}" repeatCount="indefinite"/>'
            f'<path d="M62 {y0} H270 Q286 {y0} 286 {y0 + 16} V84 Q286 100 270 100 H262 L322 116 L246 100 H62 '
            f'Q46 100 46 84 V{y0 + 16} Q46 {y0} 62 {y0} Z" fill="#ffffff" stroke="{INK}" stroke-width="2.5" stroke-linejoin="round"/>'
            f'<g font-family="{ROUND}" font-weight="700" font-size="16" fill="{INK}">{txt}</g></g>')
    return "\n    ".join(out)


def cinder():
    """Cinder drawn around its feet at (0, 0)."""
    eye_look = tanim("translate",
                     ["0 0", "0 -6", "0 -6", "0 0", "6 1", "7 1", "7 1", "0 0", "0 0", "-4 -2", "0 0"],
                     [0, T_DROP0, T_DROP1, T_DROP1 + .04, T_KEY0, T_HIT, T_ALARM1, T_BOOM, T_BACK, .88, 1], spline=True)
    # upper lid: closed for blinks, half-closed (suspicious squint) during the alarm
    lid = tanim("scale",
                ["1 0", "1 0", "1 1", "1 0", "1 0", "1 .55", "1 .55", "1 0", "1 0", "1 1", "1 0", "1 0"],
                [0, .02, .03, .04, T_ALARM0, T_ALARM0 + .03, T_ALARM1, T_ALARM1 + .02, .9, .91, .92, 1])
    chew = tanim("translate", ["0 0", "0 0", "0 3", "0 0", "0 3", "0 0", "0 0"],
                 [0, T_DROP1, T_DROP1 + .03, T_DROP1 + .06, T_DROP1 + .09, T_DROP1 + .12, 1])
    bulb = anim("fill", [BASE, RED, BASE, RED, BASE, RED, BASE, BASE],
                [0, T_ALARM0, .40, .44, .48, .52, T_ALARM1, 1], discrete=True)
    return f'''<g>{chew}
      <!-- legs -->
      <rect x="-26" y="-14" width="14" height="14" rx="4" fill="{SLATE}" stroke="{INK}" stroke-width="2.5"/>
      <rect x="12" y="-14" width="14" height="14" rx="4" fill="{SLATE}" stroke="{INK}" stroke-width="2.5"/>
      <!-- antenna -->
      <path d="M0 -98 V-118" stroke="{INK}" stroke-width="3" stroke-linecap="round"/>
      <circle cy="-122" r="6.5" fill="{BASE}" stroke="{INK}" stroke-width="2.5">{bulb}</circle>
      <!-- cloud head -->
      <circle cx="-24" cy="-86" r="16" fill="url(#yel)" stroke="{INK}" stroke-width="2.5"/>
      <circle cx="24" cy="-86" r="16" fill="url(#yel)" stroke="{INK}" stroke-width="2.5"/>
      <circle cx="0" cy="-96" r="21" fill="url(#yel)" stroke="{INK}" stroke-width="2.5"/>
      <!-- body -->
      <rect x="-44" y="-88" width="88" height="78" rx="18" fill="url(#yel)" stroke="{INK}" stroke-width="2.5"/>
      <path d="M-24 -88 h48" stroke="{YEL}" stroke-width="5"/>
      <path d="M-34 -70 q2 -10 12 -12" stroke="{YEL_L}" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      <!-- repo slot -->
      <rect x="-14" y="-108" width="28" height="6" rx="3" fill="{SLATE}"/>
      <!-- eye -->
      <circle cy="-54" r="21" fill="{SLATE}" stroke="{INK}" stroke-width="2.5"/>
      <circle cy="-54" r="17" fill="url(#eye)" stroke="{INK}" stroke-width="1.5"/>
      <g transform="translate(0 -54)">
        <g>{eye_look}<circle r="8" fill="{INK}"/><circle cx="2.8" cy="-3" r="2.6" fill="#fff"/></g>
        <g transform="translate(0 -18)"><g>{lid}<path d="M-18 0 H18 V18 H-18 Z" fill="{SLATE}"/>
          <path d="M-16 17 q16 4 32 0" stroke="#8796ad" stroke-width="2" fill="none" stroke-linecap="round"/></g></g>
        <circle r="18.2" fill="none" stroke="{SLATE}" stroke-width="2.6"/>
      </g>
      <!-- name plate -->
      <rect x="-24" y="-28" width="48" height="12" rx="4" fill="{SLATE}" stroke="{INK}" stroke-width="2"/>
      <text y="-19" text-anchor="middle" font-family="{MONO}" font-size="8" font-weight="700" fill="{TEAL_L}">BURNER</text>
    </g>'''


def puff():
    blobs = [(-36, -44, 24), (34, -50, 26), (0, -84, 30), (-18, -18, 22), (24, -16, 20), (0, -48, 30)]
    out = []
    for x, y, r in blobs:
        out.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="#e9edf3" stroke="{INK}" stroke-width="2.5">'
                   + anim("r", [0, 0, r * .7, r, r * .9, 0, 0], [0, T_BOOM, T_GONE - .01, T_GONE + .02, T_BACK - .02, T_BACK + .01, 1]) + "</circle>")
    sparks = (f'<g stroke="{RED}" stroke-width="3" stroke-linecap="round">'
              f'<path d="M-60 -60 l-12 -8 M60 -64 l12 -8 M-62 -20 l-14 2 M62 -22 l14 2 M0 -118 v-14"/></g>')
    return (f'<g opacity="0">{vis([(T_BOOM, T_BACK)])}{"".join(out)}</g>'
            f'<g opacity="0">{vis([(T_BOOM, T_GONE + .02)])}{sparks}</g>')


def build():
    pop = tanim("scale", ["1 1", "1 1", "1.12 .9", "0 0", "0 0", "1.12 1.12", "1 1", "1 1"],
                [0, T_BOOM - .01, T_BOOM + .015, T_GONE, T_BACK, T_BACK + .03, T_BACK + .05, 1], spline=True)
    wall_x = 560
    key_move = tanim("translate",
                     [f"{CX + 30} {GROUND - 70}", f"{CX + 30} {GROUND - 70}", f"{wall_x - 20} {GROUND - 66}",
                      f"{wall_x - 46} {GROUND - 30}", f"{wall_x - 50} {GROUND - 12}", f"{wall_x - 50} {GROUND - 12}"],
                     [0, T_KEY0, T_HIT, T_HIT + .06, T_HIT + .1, 1], spline=True)
    drop = tanim("translate", [f"{CX} -20", f"{CX} -20", f"{CX} {GROUND - 112}", f"{CX} {GROUND - 112}"],
                 [0, T_DROP0, T_DROP1, 1], spline=True)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" aria-label="Cinder, a yellow cloud computer with one big eye, swallows a take-home repo, catches it trying to sneak a red key out, watches the egress wall bounce the key, self-destructs in a puff, respawns fresh and says one of eight quips.">
  <title>Cinder opens the take-home so your laptop doesn't</title>
  <defs>
    <linearGradient id="yel" x1="0" x2="1"><stop offset="0" stop-color="{YEL_L}"/><stop offset=".45" stop-color="{YEL}"/><stop offset="1" stop-color="{YEL_D}"/></linearGradient>
    <linearGradient id="teal" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="{TEAL_L}"/><stop offset=".35" stop-color="{TEAL}"/><stop offset="1" stop-color="{TEAL_D}"/></linearGradient>
    <linearGradient id="base" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#7b8ca3"/><stop offset="1" stop-color="{BASE_D}"/></linearGradient>
    <radialGradient id="eye" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e6ecf5"/></radialGradient>
    <filter id="halo" x="-10%" y="-10%" width="120%" height="120%">
      <feMorphology in="SourceAlpha" operator="dilate" radius="2.2" result="d"/>
      <feFlood flood-color="#ffffff" flood-opacity=".9"/>
      <feComposite in2="d" operator="in" result="o"/>
      <feMerge><feMergeNode in="o"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>

  <g filter="url(#halo)">
    <ellipse cx="{CX}" cy="{GROUND + 1}" rx="54" ry="5" fill="{INK}" opacity=".18"/>

    <!-- egress wall -->
    <g transform="translate({wall_x} {GROUND})">
      <rect x="-9" y="-104" width="18" height="104" rx="5" fill="url(#base)" stroke="{INK}" stroke-width="2.5"/>
      <path d="M-9 -78 h18 M-9 -52 h18 M-9 -26 h18" stroke="{BASE_D}" stroke-width="2"/>
      <rect x="-30" y="-130" width="60" height="20" rx="5" fill="{SLATE}" stroke="{INK}" stroke-width="2.5"/>
      <text y="-116" text-anchor="middle" font-family="{MONO}" font-size="10" font-weight="700" fill="{TEAL_L}">egress</text>
    </g>
    <g transform="translate({wall_x + 52} {GROUND - 70}) rotate(-8)" opacity="0">{vis([(T_HIT, T_BOOM)])}
      <rect x="-42" y="-14" width="84" height="26" rx="5" fill="{RED}" stroke="{INK}" stroke-width="2.5"/>
      <text y="5" text-anchor="middle" font-family="{ROUND}" font-size="13" font-weight="800" fill="#fff">BLOCKED</text>
    </g>
    <text x="{wall_x + 26}" y="{GROUND - 6}" font-family="{MONO}" font-size="10" fill="{BASE}" opacity="0">{vis([(T_HIT, T_BOOM)])}203.0.113.7</text>

    <!-- the take-home falls in -->
    <g opacity="0">{vis([(T_DROP0, T_DROP1 + .005)])}<g>{drop}{repo_cube()}</g></g>

    <!-- the bait key sneaks out, red-handed -->
    <g opacity="0">{vis([(T_KEY0, T_BOOM)])}<g>{key_move}{key()}</g></g>

    <!-- speech -->
    {bubbles()}

    <!-- Cinder -->
    <g transform="translate({CX} {GROUND})">
      <g>{pop}{cinder()}</g>
      <g transform="translate(-58 -118) rotate(-10)" opacity="0">{vis([(T_ALARM0, T_ALARM1)])}
        <circle r="13" fill="{RED}" stroke="{INK}" stroke-width="2.5"/>
        <text y="6" text-anchor="middle" font-family="{ROUND}" font-size="18" font-weight="900" fill="#fff">!</text>
      </g>
      {puff()}
    </g>
  </g>
</svg>
'''


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "assets/cinder.svg"
    with open(out, "w") as f:
        f.write(build())
