/**
 * Synthetic poses for tests — hand-built MediaPipe landmark sets.
 *
 * Coordinates are the same as MediaPipe's: x and y run 0–1 across the picture, y grows
 * DOWNWARD. Every builder works in "true" units (1 = picture height) and then squeezes
 * x by the camera aspect, so the angles you ask for are the angles the app measures
 * whatever the picture shape (pass { aspect } when a test uses a non-square camera).
 */
const rad = d => d * Math.PI / 180;
const P = (x, y, v = 0.95) => ({ x, y, z: 0, visibility: v });
const add = (p, dx, dy) => ({ x: p.x + dx, y: p.y + dy });
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Where is the middle joint, given both ends and one bone length (both bones equal)? side = ±1 picks the bend direction. */
function hinge(a, c, bone, side = 1) {
  const m = mid(a, c), half = dist(a, c) / 2;
  const h = Math.sqrt(Math.max(0, bone * bone - half * half));
  const nx = -(c.y - a.y) / (2 * half || 1), ny = (c.x - a.x) / (2 * half || 1);
  return { x: m.x + nx * h * side, y: m.y + ny * h * side };
}
/** Distance between the ends of two equal bones meeting at `angle` degrees. */
const reach = (bone, angle) => 2 * bone * Math.sin(rad(angle) / 2);

/**
 * Assemble 33 landmarks. Each part is one point (both sides share it — a pure side view)
 * or [left, right]. Options: aspect (default 1), vis (default visibility), hide: [indices].
 */
function build(parts, opts = {}) {
  const aspect = opts.aspect || 1;
  const v = opts.vis === undefined ? 0.95 : opts.vis;
  const lm = Array.from({ length: 33 }, () => P(0.5, 0.5, 0.05));
  const put = (i, p, vv = v) => { lm[i] = P(0.5 + (p.x - 0.5) / aspect, p.y, vv); };
  const pair = (iL, iR, part) => {
    if (!part) return;
    const [l, r] = Array.isArray(part) ? part : [part, part];
    put(iL, l); put(iR, r);
  };
  if (parts.nose) { put(0, parts.nose); }
  const ear = parts.ear || (parts.nose ? [add(parts.nose, -0.02, -0.005), add(parts.nose, -0.025, -0.005)] : null);
  pair(7, 8, ear);
  pair(11, 12, parts.sh); pair(13, 14, parts.el); pair(15, 16, parts.wr);
  pair(23, 24, parts.hip); pair(25, 26, parts.kn); pair(27, 28, parts.an);
  // hands and feet follow wrists and ankles
  for (const [w, list] of [[15, [17, 19, 21]], [16, [18, 20, 22]]]) for (const i of list) lm[i] = P(lm[w].x, lm[w].y - 0.01, opts.fingerVis === undefined ? 0.1 : opts.fingerVis);
  for (const [a, list] of [[27, [29, 31]], [28, [30, 32]]]) for (const i of list) lm[i] = P(lm[a].x + 0.03 / aspect, lm[a].y + 0.02, v);
  for (const i of opts.hide || []) lm[i].visibility = 0.05;
  if (opts.sideVis) {   // { left: 0.9, right: 0.1 } — one side hidden behind the body
    for (const i of [11, 13, 15, 23, 25, 27]) lm[i].visibility = opts.sideVis.left;
    for (const i of [12, 14, 16, 24, 26, 28]) lm[i].visibility = opts.sideVis.right;
  }
  return lm;
}

const ARM = 0.11, LEG = 0.2, TORSO = 0.25;

/** Bend the hip `off` degrees away from a straight shoulder→ankle line. down=true sags, false pikes. */
function hipOnLine(s, a, backAngle, down = true) {
  const m = mid(s, a), L = dist(s, a);
  const k = (L / 2) * Math.tan(rad((180 - backAngle) / 2));
  // unit normal pointing down the picture (+y)
  let nx = -(a.y - s.y) / L, ny = (a.x - s.x) / L;
  if (ny < 0) { nx = -nx; ny = -ny; }
  return { x: m.x + nx * k * (down ? 1 : -1), y: m.y + ny * k * (down ? 1 : -1) };
}

/** Push-up / plank, side view, head on the left. elbow 160 = top, 90 = bottom. */
function pushup({ elbow = 160, back = 178, pike = false } = {}, opts) {
  const wr = { x: 0.3, y: 0.7 };
  const sh = { x: 0.3, y: 0.7 - reach(ARM, elbow) };
  const el = hinge(sh, wr, ARM, 1);
  const an = { x: 0.8, y: 0.69 };
  const hip = hipOnLine(sh, an, back, !pike);
  return build({ nose: add(sh, -0.06, -0.01), sh, el, wr, hip, kn: mid(hip, an), an }, opts);
}
const plank = (o = {}, opts) => pushup({ elbow: 172, ...o }, opts);

/** Standing / squat, side view, facing right. knee 170 = standing, 90 = deep. lean = torso degrees off vertical. */
function squat({ knee = 172, lean } = {}, opts) {
  const an = { x: 0.5, y: 0.9 };
  const a = (180 - knee) / 2;
  const kn = add(an, LEG * Math.sin(rad(a)), -LEG * Math.cos(rad(a)));
  const hip = add(kn, -LEG * Math.sin(rad(a)), -LEG * Math.cos(rad(a)));
  const t = lean === undefined ? a * 0.5 : lean;
  const sh = add(hip, TORSO * Math.sin(rad(t)), -TORSO * Math.cos(rad(t)));
  return build({ nose: add(sh, 0.03, -0.09), sh, el: add(sh, 0.04, 0.11), wr: add(sh, 0.1, 0.2), hip, kn, an }, opts);
}

/** Squat seen from the front. depth 0 = standing, 1 = bottom. cave pulls the knees together. */
function frontSquat({ depth = 0, cave = false } = {}, opts) {
  const d = depth;
  const side = (half, y) => [{ x: 0.5 + half, y }, { x: 0.5 - half, y }];
  const kneeHalf = cave ? 0.03 : 0.08 + 0.06 * d;
  return build({
    nose: { x: 0.5, y: 0.16 + 0.2 * d }, ear: side(0.03, 0.15 + 0.2 * d),
    sh: side(0.1, 0.25 + 0.2 * d), el: side(0.13, 0.37 + 0.2 * d), wr: side(0.14, 0.48 + 0.2 * d),
    hip: side(0.07, 0.5 + 0.2 * d), kn: side(kneeHalf, 0.7 + 0.02 * d), an: side(0.09, 0.9),
  }, opts);
}

/** Lunge, side view. knee = FRONT knee angle; the back knee stays a little straighter. frontIsLeft picks which landmarks carry the front leg. */
function lunge({ knee = 170, lean = 4, frontIsLeft = true } = {}, opts) {
  const an = { x: 0.6, y: 0.9 };
  const a = (180 - knee) / 2;
  const kn = add(an, LEG * Math.sin(rad(a)), -LEG * Math.cos(rad(a)));
  const hip = add(kn, -LEG * Math.sin(rad(a)), -LEG * Math.cos(rad(a)));
  const backKnee = Math.min(176, knee + 14);
  const beta = 12, gamma = beta + (180 - backKnee);
  const kn2 = add(hip, -LEG * Math.sin(rad(beta)), LEG * Math.cos(rad(beta)));
  const an2 = add(kn2, -LEG * Math.sin(rad(gamma)), LEG * Math.cos(rad(gamma)));
  const sh = add(hip, TORSO * Math.sin(rad(lean)), -TORSO * Math.cos(rad(lean)));
  const legs = frontIsLeft ? { kn: [kn, kn2], an: [an, an2] } : { kn: [kn2, kn], an: [an2, an] };
  return build({ nose: add(sh, 0.03, -0.09), sh, el: add(sh, 0.02, 0.12), wr: add(sh, 0.04, 0.23), hip, ...legs }, opts);
}

/** Pistol squat: one working leg, the other held out straight in front. */
function pistol({ knee = 170, tilt = 0 } = {}, opts) {
  const an = { x: 0.5, y: 0.9 };
  const a = (180 - knee) / 2;
  const kn = add(an, LEG * Math.sin(rad(a)), -LEG * Math.cos(rad(a)));
  const hip = add(kn, -LEG * Math.sin(rad(a)), -LEG * Math.cos(rad(a)));
  const sh = add(hip, TORSO * Math.sin(rad(a * 0.5)), -TORSO * Math.cos(rad(a * 0.5)));
  const kn2 = add(hip, LEG * 0.98, LEG * 0.2), an2 = add(kn2, LEG * 0.98, LEG * 0.2);
  return build({ nose: add(sh, 0.03, -0.09), sh: [add(sh, 0, -tilt / 2), add(sh, 0, tilt / 2)], el: add(sh, 0.1, 0.03), wr: add(sh, 0.2, 0.03), hip, kn: [kn, kn2], an: [an, an2] }, opts);
}

/** Hanging from a bar, front view. elbow 170 = dead hang, 70 = top of a pull-up. chin: 'over' | 'under' forces it; lean tips the body (swing). */
function hang({ elbow = 170, chin, lean = 0, shrug = false, hipFlex = 180 } = {}, opts) {
  const barY = 0.14;
  const side = (half, y) => [{ x: 0.5 + half, y }, { x: 0.5 - half, y }];
  const d = reach(0.1, elbow);
  const dy = shrug ? 0.05 : Math.sqrt(Math.max(0.0001, d * d - 0.03 * 0.03));
  const shY = barY + dy;
  const wr = side(0.12, barY), sh = side(0.09, shY);
  const el = [hinge(sh[0], wr[0], 0.1, -1), hinge(sh[1], wr[1], 0.1, 1)];
  const off = Math.tan(rad(lean)) * TORSO;
  const hipY = shY + TORSO;
  let noseY = shY - 0.12;
  if (chin === 'over') noseY = barY - 0.03;
  if (chin === 'under') noseY = barY + 0.05;
  return build({
    nose: { x: 0.5, y: noseY }, ear: side(0.03, noseY - 0.01), sh, el, wr,
    hip: side(0.07 , hipY).map(p => add(p, off, 0)), kn: side(0.07, hipY + LEG).map(p => add(p, off, 0)), an: side(0.07, hipY + 2 * LEG).map(p => add(p, off, 0)),
  }, opts);
}

/** Hanging leg raise, side view. hip 170 = legs down, 90 = legs horizontal. */
function legraise({ hip = 172, knee = 176 } = {}, opts) {
  const wr = { x: 0.5, y: 0.1 }, sh = { x: 0.5, y: 0.3 }, hp = { x: 0.5, y: 0.55 };
  const phi = 180 - hip;                      // thigh swings forward from straight down
  const kn = add(hp, LEG * Math.sin(rad(phi)), LEG * Math.cos(rad(phi)));
  const psi = phi - (180 - knee);             // a bent knee lets the shin drop back
  const an = add(kn, LEG * Math.sin(rad(psi)), LEG * Math.cos(rad(psi)));
  return build({ nose: add(sh, 0.03, -0.08), sh, el: mid(sh, wr), wr, hip: hp, kn, an }, opts);
}

/** Glute bridge, side view, lying on the back. hip = shoulder–hip–knee angle (small lying down, large when bridged). */
function bridge({ hip = 100 } = {}, opts) {
  const hp = { x: 0.5, y: 0.78 };
  const sh = add(hp, -TORSO, 0);
  const kn = add(hp, LEG * Math.cos(rad(180 - hip)), -LEG * Math.sin(rad(180 - hip)));
  const an = { x: kn.x + 0.08, y: 0.8 };
  return build({ nose: add(sh, -0.08, -0.02), sh, el: add(sh, 0.1, 0.01), wr: add(sh, 0.2, 0.02), hip: hp, kn, an }, opts);
}

/** Pike push-up, side view: hands and feet on the floor, hips high. */
function pike({ elbow = 160, hipsHigh = true } = {}, opts) {
  const wr = { x: 0.32, y: 0.76 };
  const sh = { x: 0.34, y: 0.76 - reach(ARM, elbow) };
  const el = hinge(sh, wr, ARM, 1);
  const hip = hipsHigh ? { x: 0.55, y: 0.4 } : { x: 0.55, y: 0.72 };
  const an = { x: 0.78, y: 0.78 };
  return build({ nose: add(sh, -0.03, 0.05), sh, el, wr, hip, kn: mid(hip, an), an }, opts);
}

/** Dips, front view: hands on bars beside the hips. flare pushes the elbows wide. */
function dip({ elbow = 165, flare = false } = {}, opts) {
  const side = (half, y) => [{ x: 0.5 + half, y }, { x: 0.5 - half, y }];
  const barY = 0.5;
  const shY = barY - reach(ARM, elbow);
  const wr = side(0.13, barY), sh = side(0.1, shY);
  let el = [hinge(sh[0], wr[0], ARM, -1), hinge(sh[1], wr[1], ARM, 1)];
  if (flare) el = side(0.26, (shY + barY) / 2);
  return build({ nose: { x: 0.5, y: shY - 0.09 }, ear: side(0.03, shY - 0.1), sh, el, wr, hip: side(0.07, shY + TORSO), kn: side(0.07, shY + TORSO + LEG), an: side(0.07, shY + TORSO + 2 * LEG) }, opts);
}

/** Inverted row, side view: hanging under a low bar, heels on the floor. sag drops the hips. */
function row({ elbow = 165, sag = 0 } = {}, opts) {
  const wr = { x: 0.35, y: 0.45 };
  const sh = { x: 0.35, y: 0.45 + reach(ARM, elbow) };
  const el = hinge(sh, wr, ARM, -1);
  const an = { x: 0.82, y: 0.74 };
  const hip = add(mid(sh, an), 0, sag);
  return build({ nose: add(sh, -0.07, -0.02), sh, el, wr, hip, kn: mid(hip, an), an }, opts);
}

/** Standing, front view, arms out in front at shoulder height. spread = distance between the wrists. */
function armsFront({ spread = 0.15, drop = 0, elbowBend = 0 } = {}, opts) {
  const side = (half, y) => [{ x: 0.5 + half, y }, { x: 0.5 - half, y }];
  const shY = 0.28;
  return build({
    nose: { x: 0.5, y: 0.18 }, ear: side(0.03, 0.17), sh: side(0.09, shY),
    el: side(0.09 + (spread / 2 - 0.09) / 2, shY + drop / 2 + elbowBend), wr: side(spread / 2, shY + drop),
    hip: side(0.07, 0.55), kn: side(0.07, 0.72), an: side(0.07, 0.9),
  }, opts);
}

/** L-sit, side view: supported on straight arms, legs out in front. legDrop tips the legs down (degrees). */
function lsit({ legDrop = 0 } = {}, opts) {
  const sh = { x: 0.45, y: 0.4 }, hip = { x: 0.45, y: 0.62 }, wr = { x: 0.45, y: 0.64 };
  const kn = add(hip, LEG * Math.cos(rad(legDrop)), LEG * Math.sin(rad(legDrop)));
  const an = add(kn, LEG * Math.cos(rad(legDrop)), LEG * Math.sin(rad(legDrop)));
  return build({ nose: add(sh, 0.03, -0.09), sh, el: mid(sh, wr), wr, hip, kn, an }, opts);
}

/** On all fours, side view. hipTilt makes one hip higher than the other (rotation). */
function allFours({ hipTilt = 0 } = {}, opts) {
  const sh = { x: 0.32, y: 0.5 }, wr = { x: 0.32, y: 0.74 }, hip = { x: 0.62, y: 0.5 }, kn = { x: 0.62, y: 0.74 }, an = { x: 0.82, y: 0.75 };
  return build({ nose: add(sh, -0.08, 0.02), sh, el: mid(sh, wr), wr, hip: [add(hip, 0, -hipTilt / 2), add(hip, 0, hipTilt / 2)], kn, an }, opts);
}

/** Half-kneeling hip-flexor stretch, side view. slump folds the torso down. */
function halfKneel({ slump = false } = {}, opts) {
  const hip = { x: 0.5, y: 0.6 };
  const sh = slump ? add(hip, 0.2, -0.06) : add(hip, 0.01, -TORSO);
  return build({ nose: add(sh, 0.03, -0.08), sh, el: add(sh, 0.02, 0.1), wr: add(sh, 0.05, 0.2), hip, kn: [add(hip, 0.2, 0.02), add(hip, -0.05, 0.2)], an: [add(hip, 0.2, 0.22), add(hip, -0.24, 0.22)] }, opts);
}

/** Lying on a foam roller, side view. */
function lying(opts) {
  const sh = { x: 0.25, y: 0.72 }, hip = { x: 0.5, y: 0.74 }, an = { x: 0.85, y: 0.78 };
  return build({ nose: add(sh, -0.08, -0.01), sh, el: add(sh, 0.08, 0.03), wr: add(sh, 0.16, 0.04), hip, kn: mid(hip, an), an }, opts);
}

/** Raise one hand above the shoulder with the palm open — the start gesture. */
function withRaisedHand(lm, { fingers = 0.8 } = {}) {
  const out = lm.map(p => ({ ...p }));
  out[15] = P(out[11].x + 0.04, out[11].y - 0.2, 0.95);
  for (const i of [17, 19, 21]) out[i] = P(out[15].x, out[15].y - 0.03, fingers);
  return out;
}

module.exports = {
  P, build, pushup, plank, squat, frontSquat, lunge, pistol, hang, legraise, bridge, pike, dip, row,
  armsFront, lsit, allFours, halfKneel, lying, withRaisedHand,
};
