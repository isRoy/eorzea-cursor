import { clamp, dist2D, expDecay, expDecayAngle, wrapAngle } from './math';

export interface PhysicsConfig {
  /** Base follow distance behind pointer in CSS pixels (at scale 1.0) */
  followOffset: number;
  /** Follow speed multiplier (0.5 - 2.5) */
  speedMultiplier: number;
  /** Character scale multiplier (0.6 - 2.0) */
  scale: number;
}

export interface PhysicsState {
  // Pet world position (screen CSS px)
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;

  // Cursor world position & motion
  cursorX: number;
  cursorY: number;
  cursorVx: number;
  cursorVy: number;
  cursorSpeed: number;
  distToCursor: number;

  // Orientation & secondary motion
  yaw: number;
  targetYaw: number;
  headYaw: number;
  bankAngle: number;
  gaitPhase: number;

  // Vertical bounce & juicy squash-and-stretch spring
  hopZ: number;
  hopVelZ: number;
  squash: number; // >0 = stretched vertically, <0 = squashed flat
  squashVel: number;

  // Input derived signals
  idleSeconds: number;
  leftDown: boolean;
  rightDown: boolean;
  isDragging: boolean;
  dragStartX: number;
  dragStartY: number;
  shakeEnergy: number;
  clickCombo: number;
  rollAngle: number;
  rollTarget: number;
  rollActive: boolean;
  rollDir: number;
  lungeOffset: number;
}

interface ShakeFlip {
  time: number;
  dir: number;
}

export class PetPhysics {
  readonly state: PhysicsState;
  private lastCursorX: number;
  private lastCursorY: number;
  private lastMoveSignX = 0;
  private shakeFlips: ShakeFlip[] = [];
  private clickTimestamps: number[] = [];
  private hasMovedOnce = false;

  constructor(startX: number, startY: number) {
    this.lastCursorX = startX;
    this.lastCursorY = startY;
    this.state = {
      x: startX - 46,
      y: startY + 12,
      vx: 0,
      vy: 0,
      speed: 0,
      cursorX: startX,
      cursorY: startY,
      cursorVx: 0,
      cursorVy: 0,
      cursorSpeed: 0,
      distToCursor: 48,
      // Default to a charming 3/4 front-right pose facing viewer
      yaw: 0.95,
      targetYaw: 0.95,
      headYaw: 0,
      bankAngle: 0,
      gaitPhase: 0,
      hopZ: 0,
      hopVelZ: 0,
      squash: 0,
      squashVel: 0,
      idleSeconds: 0,
      leftDown: false,
      rightDown: false,
      isDragging: false,
      dragStartX: startX,
      dragStartY: startY,
      shakeEnergy: 0,
      clickCombo: 0,
      rollAngle: 0,
      rollTarget: 0,
      rollActive: false,
      rollDir: 1,
      lungeOffset: 0,
    };
  }

  onCursorMove(x: number, y: number, nowMs: number): { shookHard: boolean; petPoked: boolean } {
    const s = this.state;
    const dx = x - this.lastCursorX;
    const dy = y - this.lastCursorY;
    const dist = Math.hypot(dx, dy);

    if (!this.hasMovedOnce) {
      this.hasMovedOnce = true;
      s.cursorX = x;
      s.cursorY = y;
      this.lastCursorX = x;
      this.lastCursorY = y;
      return { shookHard: false, petPoked: false };
    }

    s.cursorX = x;
    s.cursorY = y;
    this.lastCursorX = x;
    this.lastCursorY = y;

    if (dist > 1.2) {
      s.idleSeconds = 0;
    }

    if (s.leftDown && !s.isDragging) {
      if (dist2D(s.dragStartX, s.dragStartY, x, y) > 8) {
        s.isDragging = true;
      }
    }

    // Rapid horizontal direction-reversal shake detector
    let shookHard = false;
    if (Math.abs(dx) > 12) {
      const sign = Math.sign(dx);
      if (this.lastMoveSignX !== 0 && sign !== this.lastMoveSignX) {
        this.shakeFlips.push({ time: nowMs, dir: sign });
        s.shakeEnergy = clamp(s.shakeEnergy + 0.24, 0, 1.4);
      }
      this.lastMoveSignX = sign;
    }

    while (this.shakeFlips.length > 0 && nowMs - this.shakeFlips[0].time > 520) {
      this.shakeFlips.shift();
    }
    if (this.shakeFlips.length >= 6) {
      shookHard = true;
      this.shakeFlips = [];
    }

    const petPoked = dist > 22 && dist2D(x, y, s.x, s.y) < 30 && s.speed < 25;
    return { shookHard, petPoked };
  }

  onPointerDown(button: 'left' | 'right' | 'middle', x: number, y: number, nowMs: number): number {
    const s = this.state;
    s.cursorX = x;
    s.cursorY = y;
    s.idleSeconds = 0;

    if (button === 'left') {
      s.leftDown = true;
      s.dragStartX = x;
      s.dragStartY = y;
      this.clickTimestamps.push(nowMs);
      while (this.clickTimestamps.length > 0 && nowMs - this.clickTimestamps[0] > 2800) {
        this.clickTimestamps.shift();
      }
      s.clickCombo = this.clickTimestamps.length;
    } else if (button === 'right') {
      s.rightDown = true;
    }

    return s.clickCombo;
  }

  onPointerUp(button: 'left' | 'right' | 'middle', x: number, y: number): boolean {
    const s = this.state;
    s.cursorX = x;
    s.cursorY = y;
    const wasDragging = s.isDragging;
    if (button === 'left') {
      s.leftDown = false;
      s.isDragging = false;
    } else if (button === 'right') {
      s.rightDown = false;
    }
    return wasDragging;
  }

  onWheel(deltaY: number): void {
    const s = this.state;
    s.idleSeconds = 0;
    const dir = deltaY >= 0 ? 1 : -1;
    const TAU = Math.PI * 2;

    if (!s.rollActive) {
      // Start a crisp committed full 360° somersault (forward on scroll down, backflip on scroll up)
      s.rollAngle = 0;
      s.rollTarget = dir * TAU;
      s.rollActive = true;
      s.rollDir = dir;
      this.impulseHop(185, 0.22);
    } else if (dir === s.rollDir) {
      // Extend at most ~1 extra full revolution ahead while continuously scrolling,
      // so stopping the wheel always finishes cleanly upright within ~0.35s.
      const remaining = Math.abs(s.rollTarget - s.rollAngle);
      if (remaining < TAU * 0.85) {
        s.rollTarget += dir * TAU;
        if (s.hopZ < 6) {
          this.impulseHop(145, 0.14);
        }
      }
    } else {
      // Reverse direction cleanly toward the nearest full upright multiple in the new direction
      const turnsDone = dir > 0 ? Math.ceil(s.rollAngle / TAU) : Math.floor(s.rollAngle / TAU);
      s.rollTarget = turnsDone * TAU;
      if (Math.abs(s.rollTarget - s.rollAngle) < 0.4) {
        s.rollTarget += dir * TAU;
      }
      s.rollDir = dir;
    }
  }

  impulseHop(vz: number, squashImpulse = 0.22): void {
    const s = this.state;
    s.hopVelZ = Math.max(s.hopVelZ, vz);
    this.impulseSquash(squashImpulse);
  }

  impulseSquash(amount: number): void {
    this.state.squashVel += amount * 14;
  }

  step(
    dt: number,
    config: PhysicsConfig,
    viewportW: number,
    viewportH: number,
    options: {
      allowMove: boolean;
      speedBoost?: number;
      isDragging?: boolean;
      targetOverride?: { x: number; y: number } | null;
      lungeTarget?: number;
      hopGait?: boolean;
    },
  ): void {
    const s = this.state;
    const safeDt = clamp(dt, 0.001, 0.05);

    const rawCvx = (s.cursorX - this.lastCursorX) / safeDt;
    const rawCvy = (s.cursorY - this.lastCursorY) / safeDt;
    s.cursorVx = expDecay(s.cursorVx, rawCvx, 18, safeDt);
    s.cursorVy = expDecay(s.cursorVy, rawCvy, 18, safeDt);
    s.cursorSpeed = Math.hypot(s.cursorVx, s.cursorVy);
    s.shakeEnergy = Math.max(0, s.shakeEnergy - safeDt * 0.75);
    s.idleSeconds += safeDt;

    s.lungeOffset = expDecay(s.lungeOffset, options.lungeTarget ?? 0, 22, safeDt);

    // Full-revolution committed 360° somersault progression (~0.34s per crisp spin, always lands upright!)
    if (s.rollActive) {
      const rem = s.rollTarget - s.rollAngle;
      const absRem = Math.abs(rem);
      // Fast angular velocity (~19 rad/s ≈ 3 turns/sec), easing smoothly into the upright landing
      const spinSpeed = clamp(12.5 + absRem * 2.4, 13.5, 22.0);
      const stepAngle = Math.sign(rem) * spinSpeed * safeDt;
      if (Math.abs(stepAngle) >= absRem) {
        s.rollAngle = 0;
        s.rollTarget = 0;
        s.rollActive = false;
        // Juicy upright landing bounce!
        this.impulseSquash(-0.26);
      } else {
        s.rollAngle += stepAngle;
      }
    } else {
      s.rollAngle = 0;
    }

    // Target point sits neatly alongside/just behind the click hotspot
    const anchorX = options.targetOverride ? options.targetOverride.x : s.cursorX;
    const anchorY = options.targetOverride ? options.targetOverride.y : s.cursorY;
    const toAnchorX = anchorX - s.x;
    const toAnchorY = anchorY - s.y;
    const rawDist = Math.hypot(toAnchorX, toAnchorY);
    s.distToCursor = dist2D(s.x, s.y, s.cursorX, s.cursorY);

    const stopRadius = options.targetOverride
      ? 6
      : (options.isDragging ? config.followOffset * 0.62 : config.followOffset) * config.scale;
    const nearTopEdge = anchorY < 86 * config.scale;

    let goalX = anchorX;
    let goalY = anchorY;
    if (rawDist > 0.001 && !options.targetOverride) {
      const nx = toAnchorX / rawDist;
      const ny = toAnchorY / rawDist;
      goalX = anchorX - nx * stopRadius;
      goalY = anchorY - ny * stopRadius;
      if (nearTopEdge) {
        goalY = Math.max(goalY, anchorY + 38 * config.scale);
      }
    }

    const margin = 36 * config.scale;
    goalX = clamp(goalX, margin, Math.max(margin, viewportW - margin));
    goalY = clamp(goalY, margin, Math.max(margin, viewportH - margin));

    if (options.allowMove) {
      const gx = goalX - s.x;
      const gy = goalY - s.y;
      const gDist = Math.hypot(gx, gy);

      if (gDist > 0.6 || s.speed > 2) {
        // Exact critically-damped spring (zeta = 1.0, Unity SmoothDamp formula):
        // Snappy cross-screen follow with MATHEMATICALLY ZERO overshoot or end-of-motion reverse bounce!
        const boost = (options.speedBoost ?? 1) * config.speedMultiplier;
        const baseSmoothTime = options.isDragging ? 0.055 : 0.115;
        const smoothTime = clamp(baseSmoothTime / Math.max(0.35, boost), 0.032, 0.35);
        const omega = 2 / smoothTime;
        const xTerm = omega * safeDt;
        const expFactor = 1 / (1 + xTerm + 0.48 * xTerm * xTerm + 0.235 * xTerm * xTerm * xTerm);

        const maxDistStep = 4400 * boost * smoothTime;
        let changeX = s.x - goalX;
        let changeY = s.y - goalY;
        const changeMag = Math.hypot(changeX, changeY);
        if (changeMag > maxDistStep && changeMag > 1e-5) {
          const clampScale = maxDistStep / changeMag;
          changeX *= clampScale;
          changeY *= clampScale;
        }
        const targetClampedX = s.x - changeX;
        const targetClampedY = s.y - changeY;

        const tempX = (s.vx + omega * changeX) * safeDt;
        const tempY = (s.vy + omega * changeY) * safeDt;
        s.vx = (s.vx - omega * tempX) * expFactor;
        s.vy = (s.vy - omega * tempY) * expFactor;

        let nextX = targetClampedX + (changeX + tempX) * expFactor;
        let nextY = targetClampedY + (changeY + tempY) * expFactor;

        // Prevent even floating-point micro-overshoot past the goal
        if ((goalX - s.x) * (nextX - goalX) + (goalY - s.y) * (nextY - goalY) > 0) {
          nextX = goalX;
          nextY = goalY;
          s.vx = 0;
          s.vy = 0;
        }

        s.x = clamp(nextX, margin * 0.5, Math.max(margin, viewportW - margin * 0.5));
        s.y = clamp(nextY, margin * 0.5, Math.max(margin, viewportH - margin * 0.5));
      } else {
        s.vx = 0;
        s.vy = 0;
      }
    } else {
      s.vx = expDecay(s.vx, 0, 18, safeDt);
      s.vy = expDecay(s.vy, 0, 18, safeDt);
      s.x = clamp(s.x + s.vx * safeDt, margin * 0.5, Math.max(margin, viewportW - margin * 0.5));
      s.y = clamp(s.y + s.vy * safeDt, margin * 0.5, Math.max(margin, viewportH - margin * 0.5));
    }

    s.speed = Math.hypot(s.vx, s.vy);

    // Smooth, continuous orientation with ZERO end-of-motion snap-turns:
    // 1. While actively moving, apply a smooth continuous front-3/4 bias (no discontinuous threshold jump).
    // 2. When arriving and stopping, HOLD the arrival heading naturally (like Cat Cursor) — never whip around!
    // 3. Only if left completely facing away (back turned) for > 0.9s while idle, slowly & lazily peek back.
    let turnLambda = 11.5;
    if (s.speed > 42 && rawDist > stopRadius + 6) {
      const moveYaw = Math.atan2(s.vy, s.vx);
      // Smooth continuous blend pulling horizontal travel gently (~28°) toward viewer so both eyes read cleanly
      const horizFactor = Math.max(0, 1 - Math.abs(Math.sin(moveYaw)) * 1.45);
      const frontPull = (Math.cos(moveYaw) >= 0 ? 0.52 : -0.52) * horizFactor;
      s.targetYaw = wrapAngle(moveYaw + frontPull);
      turnLambda = 14.5;
    } else if (s.idleSeconds > 0.95 && Math.sin(s.yaw) < -0.55) {
      // Lazy gentle peek-back only if standing completely back-turned for nearly a second
      const keepRight = Math.cos(s.yaw) >= 0;
      s.targetYaw = keepRight ? 0.85 : Math.PI - 0.85;
      turnLambda = 2.8;
    }

    const prevYaw = s.yaw;
    s.yaw = expDecayAngle(s.yaw, s.targetYaw, turnLambda, safeDt);
    const turnRate = wrapAngle(s.yaw - prevYaw) / safeDt;
    s.bankAngle = expDecay(s.bankAngle, clamp(turnRate * 0.022, -0.2, 0.2), 14, safeDt);

    // Subtle head tracking within ±32° toward cursor without jerking the body
    const desiredHeadWorld = Math.atan2(s.cursorY - s.y, s.cursorX - s.x);
    const relHead = clamp(wrapAngle(desiredHeadWorld - s.yaw), -0.55, 0.55);
    s.headYaw = expDecay(s.headYaw, relHead, 10, safeDt);

    // Energetic bouncy gait frequency scales smoothly with true speed
    if (s.speed > 18) {
      const freq = 2.0 + clamp(s.speed / 160, 0, 4.4);
      const prevSin = Math.sin(s.gaitPhase * Math.PI * 2);
      s.gaitPhase = (s.gaitPhase + safeDt * freq) % 1;
      const nextSin = Math.sin(s.gaitPhase * Math.PI * 2);
      if (options.hopGait && prevSin <= 0 && nextSin > 0 && s.hopZ <= 1.5) {
        const hopStrength = clamp(115 + s.speed * 0.2, 115, 255);
        this.impulseHop(hopStrength, 0.14);
      }
    } else {
      s.gaitPhase = expDecay(s.gaitPhase, 0, 8, safeDt);
    }

    // Vertical hop gravity
    if (s.hopZ > 0 || s.hopVelZ > 0) {
      const gravity = 1480;
      s.hopZ += s.hopVelZ * safeDt;
      s.hopVelZ -= gravity * safeDt;
      if (s.hopZ <= 0) {
        const impact = Math.abs(s.hopVelZ);
        s.hopZ = 0;
        s.hopVelZ = 0;
        if (impact > 90) {
          this.impulseSquash(-clamp(impact / 1050, 0.06, 0.28));
        }
      }
    }

    // Damped harmonic spring for squash & stretch
    const k = 240;
    const damping = 18;
    const force = -k * s.squash - damping * s.squashVel;
    s.squashVel += force * safeDt;
    s.squash = clamp(s.squash + s.squashVel * safeDt, -0.34, 0.36);
  }
}
