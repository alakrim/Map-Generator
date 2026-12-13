// Smooth 3D Orbital / Tactical Skyrim Camera with Inertia, Zoom-to-Cursor,
// Touch Pinch/Tilt Support, and Accurate 3D Heightfield Raycasting.

import { clamp, lerp } from '../core/rng.js';

export function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1 / Math.tan(fovRad * 0.5);
  const nf = 1 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / Math.max(0.01, aspect);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

export function mat4LookAt(eye, target, up) {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const out = new Float32Array(16);
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

export function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const c4 = col * 4;
    for (let row = 0; row < 4; row++) {
      out[c4 + row] =
        a[row] * b[c4] +
        a[row + 4] * b[c4 + 1] +
        a[row + 8] * b[c4 + 2] +
        a[row + 12] * b[c4 + 3];
    }
  }
  return out;
}

export function mat4Invert(m) {
  const out = new Float32Array(16);
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-10) return null;
  det = 1 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

export class MapCamera {
  constructor() {
    this.minDistance = 0.13;
    this.maxDistance = 2.55;
    this.minPitch = 0.38; // Dramatic low-angle Skyrim horizon flight (~22 deg)
    this.maxPitch = 1.48; // Nearly top-down grand strategy view (~85 deg)
    this.fov = (42 * Math.PI) / 180;

    // Live smoothed state
    this.targetX = 0;
    this.targetY = 0.03;
    this.targetZ = 0.02;
    this.distance = 1.94;
    this.pitch = 1.04;
    this.yaw = 0;

    // Desired target state (exponentially damped toward every frame)
    this.goalX = 0;
    this.goalTargetY = 0.03;
    this.goalZ = 0.02;
    this.goalDistance = 1.94;
    this.goalPitch = 1.04;
    this.goalYaw = 0;
    this.autoTilt = true;

    // Tactile AAA drag-release momentum & parabolic long-distance flight arc
    this.velX = 0;
    this.velZ = 0;
    this._flyArc = null;

    this.width = 1280;
    this.height = 720;
    this.eye = new Float32Array(3);
    this.view = new Float32Array(16);
    this.proj = new Float32Array(16);
    this.viewProj = new Float32Array(16);
    this.invViewProj = new Float32Array(16);

    this.updateMatrices();
  }

  resize(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.updateMatrices();
  }

  // Natural zoom fraction: 0 = fully zoomed out (orbital), 1 = fully zoomed in (tactical)
  get zoomNormalized() {
    const logMin = Math.log(this.minDistance);
    const logMax = Math.log(this.maxDistance);
    return clamp(1 - (Math.log(this.distance) - logMin) / (logMax - logMin), 0, 1);
  }

  get isMoving() {
    return Boolean(this._flyArc)
      || Math.hypot(this.velX, this.velZ) > 0.004
      || Math.abs(this.targetX - this.goalX) > 0.0008
      || Math.abs(this.targetZ - this.goalZ) > 0.0008
      || Math.abs(this.distance - this.goalDistance) > 0.0015
      || Math.abs(this.pitch - this.goalPitch) > 0.0015
      || Math.abs(this.yaw - this.goalYaw) > 0.0015;
  }

  getState() {
    return {
      u: clamp((this.goalX + 1) * 0.5, 0, 1),
      v: clamp((this.goalZ + 1) * 0.5, 0, 1),
      targetX: this.goalX,
      targetY: this.goalTargetY,
      targetZ: this.goalZ,
      distance: this.goalDistance,
      pitch: this.goalPitch,
      yaw: this.goalYaw,
      zoom: this.zoomNormalized,
    };
  }

  setState(cam = {}, { immediate = false } = {}) {
    this._flyArc = null;
    this.velX = 0;
    this.velZ = 0;
    if (cam.u !== undefined) this.goalX = clamp(cam.u * 2 - 1, -0.96, 0.96);
    if (cam.v !== undefined) this.goalZ = clamp(cam.v * 2 - 1, -0.96, 0.96);
    if (cam.targetX !== undefined) this.goalX = clamp(cam.targetX, -0.96, 0.96);
    if (cam.targetY !== undefined) this.goalTargetY = clamp(cam.targetY, 0.02, 0.45);
    if (cam.targetZ !== undefined) this.goalZ = clamp(cam.targetZ, -0.96, 0.96);
    if (cam.distance !== undefined) this.goalDistance = clamp(cam.distance, this.minDistance, this.maxDistance);
    if (cam.pitch !== undefined) {
      this.goalPitch = clamp(cam.pitch, this.minPitch, this.maxPitch);
      this.autoTilt = false;
    }
    if (cam.yaw !== undefined) this.goalYaw = cam.yaw;
    if (immediate) {
      this.targetX = this.goalX;
      this.targetY = this.goalTargetY;
      this.targetZ = this.goalZ;
      this.distance = this.goalDistance;
      this.pitch = this.goalPitch;
      this.yaw = this.goalYaw;
      this.updateMatrices();
    }
  }

  stopMomentum() {
    this.velX = 0;
    this.velZ = 0;
    this._flyArc = null;
  }

  addPanMomentum(screenVxPxPerSec, screenVyPxPerSec) {
    const worldPerPx = (2 * this.distance * Math.tan(this.fov * 0.5)) / Math.max(1, this.height);
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const pitchBoost = 1 / Math.max(0.40, Math.sin(this.pitch));
    const vx = (-screenVxPxPerSec * cosY - screenVyPxPerSec * pitchBoost * sinY) * worldPerPx;
    const vz = (screenVxPxPerSec * sinY - screenVyPxPerSec * pitchBoost * cosY) * worldPerPx;
    const maxV = this.distance * 2.2;
    const mag = Math.hypot(vx, vz);
    const scale = mag > maxV ? maxV / mag : 1;
    this.velX = vx * scale;
    this.velZ = vz * scale;
  }

  setViewportDefaults() {
    this.stopMomentum();
    this.goalX = 0;
    this.goalTargetY = 0.03;
    this.goalZ = 0.02;
    this.goalDistance = 1.94;
    this.goalPitch = 1.04;
    this.goalYaw = 0;
    this.autoTilt = true;
  }

  flyToUV(u, v, { distance = 0.62, pitch = 0.68, yaw = null, targetY = null } = {}) {
    this.velX = 0;
    this.velZ = 0;
    const endX = clamp(u * 2 - 1, -0.92, 0.92);
    const endZ = clamp(v * 2 - 1, -0.92, 0.92);
    const endDist = clamp(distance, this.minDistance, this.maxDistance);
    const endPitch = pitch !== null ? clamp(pitch, this.minPitch, this.maxPitch) : this.goalPitch;
    const endY = targetY !== null ? clamp(targetY, 0.02, 0.45) : this.goalTargetY;
    const span = Math.hypot(endX - this.targetX, endZ - this.targetZ);

    // Smooth parabolic camera swoop across longer city-to-city flights (orbital dives glide directly down!)
    if (span > 0.22 && endDist < 0.72 && this.distance < 0.95) {
      const peakDist = clamp(Math.max(this.distance, endDist) + span * 0.42, endDist, this.maxDistance * 0.88);
      this._flyArc = {
        elapsed: 0,
        duration: clamp(0.65 + span * 0.35, 0.65, 1.15),
        startX: this.targetX,
        startY: this.targetY,
        startZ: this.targetZ,
        startDist: this.distance,
        startPitch: this.pitch,
        peakDist,
        endX,
        endY,
        endZ,
        endDist,
        endPitch,
      };
    } else {
      this._flyArc = null;
    }

    this.goalX = endX;
    this.goalZ = endZ;
    this.goalTargetY = endY;
    this.goalDistance = endDist;
    if (pitch !== null) {
      this.goalPitch = endPitch;
      this.autoTilt = false;
    }
    if (yaw !== null) this.goalYaw = yaw;
  }

  panByScreenDelta(dxPx, dyPx) {
    this._flyArc = null;
    // Scale pan speed proportional to camera distance so ground tracks cursor 1:1
    const worldPerPx = (2 * this.distance * Math.tan(this.fov * 0.5)) / Math.max(1, this.height);
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    // Screen X moves along camera right, Screen Y moves along projected ground forward
    const pitchBoost = 1 / Math.max(0.38, Math.sin(this.pitch));
    const rightX = cosY;
    const rightZ = -sinY;
    const fwdX = -sinY;
    const fwdZ = -cosY;

    const moveX = (-dxPx * rightX + dyPx * pitchBoost * fwdX) * worldPerPx;
    const moveZ = (-dxPx * rightZ + dyPx * pitchBoost * fwdZ) * worldPerPx;
    this.goalX = clamp(this.goalX + moveX, -0.96, 0.96);
    this.goalZ = clamp(this.goalZ + moveZ, -0.96, 0.96);
  }

  orbitByScreenDelta(dxPx, dyPx) {
    this._flyArc = null;
    this.goalYaw -= dxPx * 0.0055;
    this.goalPitch = clamp(this.goalPitch + dyPx * 0.0052, this.minPitch, this.maxPitch);
    this.autoTilt = false;
  }

  zoomByFactor(factor, anchorScreenX = null, anchorScreenY = null) {
    this._flyArc = null;
    this.velX *= 0.4;
    this.velZ *= 0.4;
    const prevDist = this.goalDistance;
    const nextDist = clamp(prevDist * factor, this.minDistance, this.maxDistance);
    if (Math.abs(nextDist - prevDist) < 1e-5) return;

    // Exact 1:1 Zoom-to-Cursor anchor so the hovered city stays locked directly under the pointer!
    if (anchorScreenX !== null && anchorScreenY !== null) {
      const hitBefore = this.rayPlaneIntersect(anchorScreenX, anchorScreenY, this.targetY);
      this.goalDistance = nextDist;
      if (hitBefore) {
        const pull = 1 - nextDist / prevDist;
        this.goalX = clamp(this.goalX + (hitBefore.x - this.goalX) * pull * 0.92, -0.96, 0.96);
        this.goalZ = clamp(this.goalZ + (hitBefore.z - this.goalZ) * pull * 0.92, -0.96, 0.96);
      }
    } else {
      this.goalDistance = nextDist;
    }

    // Skyrim feel: zooming in naturally lowers pitch for dramatic 3D mountain horizons!
    if (this.autoTilt) {
      const zt = 1 - (Math.log(this.goalDistance) - Math.log(this.minDistance)) / (Math.log(this.maxDistance) - Math.log(this.minDistance));
      this.goalPitch = clamp(lerp(1.26, 0.56, Math.pow(zt, 0.85)), this.minPitch, this.maxPitch);
    }
  }

  resetNorth() {
    // Shortest angular path to 0
    const twoPi = Math.PI * 2;
    this.yaw = ((this.yaw % twoPi) + twoPi + Math.PI) % twoPi - Math.PI;
    this.goalYaw = 0;
  }

  step(dtSec) {
    const dt = Math.min(0.28, Math.max(0.001, dtSec));

    if (this._flyArc) {
      const arc = this._flyArc;
      arc.elapsed += dt;
      const u = clamp(arc.elapsed / arc.duration, 0, 1);
      // Cubic ease-in-out
      const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) * 0.5;
      this.targetX = lerp(arc.startX, arc.endX, e);
      this.targetY = lerp(arc.startY, arc.endY, e);
      this.targetZ = lerp(arc.startZ, arc.endZ, e);
      const baseDist = lerp(arc.startDist, arc.endDist, e);
      const lift = 4 * u * (1 - u) * Math.max(0, arc.peakDist - baseDist);
      this.distance = baseDist + lift;
      this.pitch = lerp(arc.startPitch, arc.endPitch, e);
      const kYaw = 1 - Math.exp(-dt * 10);
      this.yaw = lerp(this.yaw, this.goalYaw, kYaw);
      if (u >= 1) this._flyArc = null;
      this.updateMatrices();
      return;
    }

    // Smooth exponential flick-pan inertia decay
    if (Math.hypot(this.velX, this.velZ) > 0.002) {
      this.goalX = clamp(this.goalX + this.velX * dt, -0.96, 0.96);
      this.goalZ = clamp(this.goalZ + this.velZ * dt, -0.96, 0.96);
      const drag = Math.exp(-dt * 6.5);
      this.velX *= drag;
      this.velZ *= drag;
    } else {
      this.velX = 0;
      this.velZ = 0;
    }

    const k = 1 - Math.exp(-dt * 11.5);
    this.targetX = lerp(this.targetX, this.goalX, k);
    this.targetY = lerp(this.targetY, this.goalTargetY, k);
    this.targetZ = lerp(this.targetZ, this.goalZ, k);
    this.distance = lerp(this.distance, this.goalDistance, k);
    this.pitch = lerp(this.pitch, this.goalPitch, k);
    this.yaw = lerp(this.yaw, this.goalYaw, k);
    this.updateMatrices();
  }

  updateMatrices() {
    // A perpendicular view gives the Canvas renderer an affine map projection.
    if (this.flat) this.pitch = this.goalPitch = Math.PI / 2 - 0.000001;
    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    this.eye[0] = this.targetX + this.distance * cosP * sinY;
    this.eye[1] = this.targetY + this.distance * sinP;
    this.eye[2] = this.targetZ + this.distance * cosP * cosY;

    // Detail views can be closer than the normal world near plane. Keep
    // the original depth precision at all standard camera distances.
    const near = Math.max(Math.min(0.012, this.distance * 0.16), Math.min(0.04, this.distance * 0.05));
    this.proj = mat4Perspective(this.fov, this.width / this.height, near, 18.0);
    this.view = mat4LookAt(this.eye, [this.targetX, this.targetY, this.targetZ], [0, 1, 0]);
    this.viewProj = mat4Multiply(this.proj, this.view);
    const inv = mat4Invert(this.viewProj);
    if (inv) this.invViewProj = inv;
  }

  // Project a 3D world point (wx, wy, wz) into CSS pixel screen coordinates
  projectWorldToScreen(wx, wy, wz) {
    const m = this.viewProj;
    const cx = m[0] * wx + m[4] * wy + m[8] * wz + m[12];
    const cy = m[1] * wx + m[5] * wy + m[9] * wz + m[13];
    const cz = m[2] * wx + m[6] * wy + m[10] * wz + m[14];
    const cw = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
    if (cw <= 0.001) return null;
    const ndcX = cx / cw;
    const ndcY = cy / cw;
    const ndcZ = cz / cw;
    return {
      x: (ndcX * 0.5 + 0.5) * this.width,
      y: (0.5 - ndcY * 0.5) * this.height,
      depth: ndcZ,
      visible: ndcX >= -1.25 && ndcX <= 1.25 && ndcY >= -1.25 && ndcY <= 1.25 && ndcZ >= -1 && ndcZ <= 1,
    };
  }

  // Project normalized map UV (u, v) + elevation to screen pixel coordinates
  projectUVToScreen(u, v, elevation = 0, seaLevel = 0.42, reliefScale = 0.22) {
    const wx = u * 2 - 1;
    const wz = v * 2 - 1;
    const alt = Math.max(0, (elevation - seaLevel) / (1 - seaLevel));
    const wy = alt > 0 ? Math.pow(alt, 1.22) * reliefScale : 0;
    return this.projectWorldToScreen(wx, wy, wz);
  }

  unprojectRay(screenX, screenY) {
    const ndcX = (screenX / this.width) * 2 - 1;
    const ndcY = 1 - (screenY / this.height) * 2;
    const m = this.invViewProj;

    const unproj = (z) => {
      const x = m[0] * ndcX + m[4] * ndcY + m[8] * z + m[12];
      const y = m[1] * ndcX + m[5] * ndcY + m[9] * z + m[13];
      const zz = m[2] * ndcX + m[6] * ndcY + m[10] * z + m[14];
      const w = m[3] * ndcX + m[7] * ndcY + m[11] * z + m[15] || 1;
      return [x / w, y / w, zz / w];
    };

    const nearPt = unproj(-1);
    const farPt = unproj(1);
    let dx = farPt[0] - nearPt[0];
    let dy = farPt[1] - nearPt[1];
    let dz = farPt[2] - nearPt[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    return { origin: nearPt, dir: [dx, dy, dz] };
  }

  rayPlaneIntersect(screenX, screenY, planeY = 0) {
    const { origin, dir } = this.unprojectRay(screenX, screenY);
    if (Math.abs(dir[1]) < 1e-5) return null;
    const t = (planeY - origin[1]) / dir[1];
    if (t < 0) return null;
    return {
      x: origin[0] + dir[0] * t,
      y: planeY,
      z: origin[2] + dir[2] * t,
    };
  }

  // Exact raymarching onto the 3D displaced heightfield for razor-sharp picking on mountain peaks!
  screenToTerrain(screenX, screenY, terrain, reliefScale = 0.22) {
    const { origin, dir } = this.unprojectRay(screenX, screenY);
    if (dir[1] >= -1e-4) return null;

    // Intersect bounding planes y = maxH and y = 0
    const maxH = reliefScale + 0.04;
    const tMin = Math.max(0.01, (maxH - origin[1]) / dir[1]);
    const tMax = Math.max(tMin + 0.05, (0 - origin[1]) / dir[1]);

    const heightAt = (wx, wz) => {
      const u = (wx + 1) * 0.5;
      const v = (wz + 1) * 0.5;
      if (u < 0 || u > 1 || v < 0 || v > 1) return -1;
      const e = terrain.sampleElevation(u, v);
      const alt = Math.max(0, (e - terrain.seaLevel) / (1 - terrain.seaLevel));
      return alt > 0 ? Math.pow(alt, 1.22) * reliefScale : 0;
    };

    const steps = 36;
    let prevT = tMin;
    let hitT = tMax;
    let found = false;

    for (let i = 1; i <= steps; i++) {
      const t = lerp(tMin, tMax, i / steps);
      const wx = origin[0] + dir[0] * t;
      const wy = origin[1] + dir[1] * t;
      const wz = origin[2] + dir[2] * t;
      const h = heightAt(wx, wz);
      if (h >= 0 && wy <= h) {
        // Binary refine between prevT and t
        let lo = prevT;
        let hi = t;
        for (let b = 0; b < 6; b++) {
          const mid = (lo + hi) * 0.5;
          const mx = origin[0] + dir[0] * mid;
          const my = origin[1] + dir[1] * mid;
          const mz = origin[2] + dir[2] * mid;
          if (my <= heightAt(mx, mz)) hi = mid;
          else lo = mid;
        }
        hitT = (lo + hi) * 0.5;
        found = true;
        break;
      }
      prevT = t;
    }

    const wx = origin[0] + dir[0] * hitT;
    const wz = origin[2] + dir[2] * hitT;
    const u = (wx + 1) * 0.5;
    const v = (wz + 1) * 0.5;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;

    const e = terrain.sampleElevation(u, v);
    const alt = Math.max(0, (e - terrain.seaLevel) / (1 - terrain.seaLevel));
    return {
      u, v,
      wx, wz,
      wy: alt > 0 ? Math.pow(alt, 1.22) * reliefScale : 0,
      elevation: e,
      found,
    };
  }
}
