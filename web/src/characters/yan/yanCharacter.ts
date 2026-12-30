import { clamp, pickRandom, randInt, smoothstep, wrapAngle, type Vec3 } from '../../engine/math';
import {
  buildSmoothLoopsPath,
  buildTaperedRibbonPath,
  projectLocalPoint,
  SmoothContourBuilder,
  SpringPoint2D,
  type MetaballBlob,
  type MetaballCapsule,
  type ProjectedPoint,
  type RigPoseTransform,
} from '../../engine/rig3d';
import { shouldSpawnDamageNumber } from '../../engine/settings';
import type { CharacterRenderContext, CharacterRuntimeContext, CharacterSpec } from '../types';
import { getYanPalette, YAN_VARIANTS, type YanPalette } from './palettes';

const NORMAL_SKILLS = ['自动攻击', '轻轻蹭一下', '温和的平A', '小羊头槌'] as const;
const SAVAGE_SKILLS = ['强化平A', '精神百倍的头槌', '友情一顶', '顺手一撞'] as const;
const PROVOKE_LINES = [
  '我的骑士在哪里？',
  '刚才只是轻轻蹭了一下…',
  '咦，那位坦克怎么躺下了？',
  '我只是一只体型偏小的温顺小羊',
  '好想找小松鼠贴贴呀…',
  '大家怎么又回起跑线了？',
  '嗯？刚才有开无敌吗？',
] as const;

interface HornNodeSpec {
  pos: Vec3;
  r: number;
}

/**
 * Generates the iconic FF14 Yan arching segmented horn curve for left (-1) or right (+1) side.
 * Emerges thick from the temple of the giant dark head, curves outward & downward,
 * and flicks subtly outward-upward at the pointed tip (matching Yan_front / side / rear).
 */
function getHornSpec(side: -1 | 1): HornNodeSpec[] {
  // Root sits flush right at the head's outer temple surface (y = ±18.0 vs head silhouette ±19.4),
  // so crossing between behind-head and in-front-of-head near ±82°/±98° produces ZERO visible jump!
  return [
    { pos: { x: 8.4, y: side * 18.0, z: 27.6 }, r: 7.4 },
    { pos: { x: 9.0, y: side * 24.4, z: 27.6 }, r: 7.0 },
    { pos: { x: 9.5, y: side * 29.8, z: 22.6 }, r: 5.9 },
    { pos: { x: 9.6, y: side * 33.0, z: 16.8 }, r: 4.5 },
    { pos: { x: 9.2, y: side * 36.8, z: 14.8 }, r: 2.7 },
    { pos: { x: 8.6, y: side * 40.2, z: 16.8 }, r: 0.9 },
  ];
}

interface DrawLayer {
  depth: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

export class YanCharacter implements CharacterSpec {
  readonly id = 'yan';
  readonly name = 'M6S 零式羊 (Yan)';
  readonly subtitle = '大头呆萌大眼小羊 · 平A 40万物理大爹';
  readonly followOffset = 36;
  readonly hopGait = true;
  readonly variants = YAN_VARIANTS;
  readonly defaultVariantId = 'classic';

  private readonly bodyContour = new SmoothContourBuilder(34);
  private readonly headContour = new SmoothContourBuilder(30);
  private readonly tailSpring = new SpringPoint2D(0, 0);
  private tailInitialized = false;
  private dustTimer = 0;
  private zzzTimer = 0;
  private grazeTimer = 0;
  private provokeFlash = 0;
  private provokeBubbleCooldown = 0;
  private lastProvokeLineIdx = -1;
  private muAutoCooldown = 0;
  private blinkTimer = 3.2;
  private blinkRemaining = 0;
  private dragBubbleCooldown = 0;

  onUpdate(r: CharacterRuntimeContext): void {
    const { physics, sm, vfx, dt, scale } = r;

    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkRemaining = 0.12;
      this.blinkTimer = 2.8 + Math.random() * 3.2;
    }
    if (this.blinkRemaining > 0) {
      this.blinkRemaining = Math.max(0, this.blinkRemaining - dt);
    }

    if (this.provokeFlash > 0) {
      this.provokeFlash = Math.max(0, this.provokeFlash - dt);
    }
    if (this.provokeBubbleCooldown > 0) {
      this.provokeBubbleCooldown = Math.max(0, this.provokeBubbleCooldown - dt);
    }
    if (this.muAutoCooldown > 0) {
      this.muAutoCooldown = Math.max(0, this.muAutoCooldown - dt);
    }
    if (this.dragBubbleCooldown > 0) {
      this.dragBubbleCooldown = Math.max(0, this.dragBubbleCooldown - dt);
    }

    // Spring-physics bounce offset for the round golden fleece tail, tightly tethered so it can NEVER detach at high speed
    const rumpX = physics.x - Math.cos(physics.yaw) * 14 * scale;
    const rumpY = physics.y - Math.sin(physics.yaw) * 6 * scale - (18 + physics.hopZ) * 0.92 * scale;
    if (!this.tailInitialized) {
      this.tailSpring.x = rumpX;
      this.tailSpring.y = rumpY;
      this.tailInitialized = true;
    } else {
      this.tailSpring.step(rumpX, rumpY, 260, 18, dt);
      // Hard leash clamp: keep spring within 6px * scale of rump even during 4000px/s drags!
      const tdx = this.tailSpring.x - rumpX;
      const tdy = this.tailSpring.y - rumpY;
      const tDist = Math.hypot(tdx, tdy);
      const maxSpringLag = 6 * scale;
      if (tDist > maxSpringLag && tDist > 1e-4) {
        const k = maxSpringLag / tDist;
        this.tailSpring.x = rumpX + tdx * k;
        this.tailSpring.y = rumpY + tdy * k;
      }
    }

    if (sm.state === 'run' || sm.state === 'sprint' || sm.state === 'drag') {
      this.dustTimer -= dt;
      if (this.dustTimer <= 0) {
        this.dustTimer = sm.state === 'sprint' ? 0.055 : 0.11;
        vfx.spawnDust(physics.x, physics.y + 4 * scale);
      }
    }

    if (r.showBubbles && sm.state === 'drag' && sm.stateTime > 0.45 && this.dragBubbleCooldown <= 0) {
      this.dragBubbleCooldown = 6.0;
      vfx.setBubble('咬住了，不松口，咩', 1.8);
    }

    if (sm.state === 'graze') {
      this.grazeTimer -= dt;
      if (this.grazeTimer <= 0) {
        this.grazeTimer = 0.85;
        const muzzleX = physics.x + Math.cos(physics.yaw) * 18 * scale;
        const muzzleY = physics.y + Math.sin(physics.yaw) * 7 * scale;
        vfx.spawnGrassMunch(muzzleX, muzzleY);
      }
    }

    if (sm.state === 'sleep') {
      this.zzzTimer -= dt;
      if (this.zzzTimer <= 0) {
        this.zzzTimer = 1.05;
        vfx.spawnZzz(physics.x + 12 * scale, physics.y - 26 * scale);
      }
    }
  }

  onPrimaryAction(r: CharacterRuntimeContext, clickCombo: number): void {
    const { physics, sm, vfx, audio } = r;
    const palette = getYanPalette(r.variantId);
    const enraged = sm.enrageRemaining > 0;

    r.triggerHop(enraged ? 185 : 135, -0.26);

    let tier: 'normal' | 'crit' | 'directCrit' | 'savage';
    let amount: number;
    let label: string;

    if (enraged) {
      tier = 'savage';
      amount = Math.random() < 0.28 ? 999999 : randInt(724_500, 1_384_920);
      label = pickRandom(SAVAGE_SKILLS);
    } else {
      const roll = Math.random();
      if (roll > 0.52) {
        tier = 'directCrit';
        amount = randInt(392_400, 468_950);
      } else if (roll > 0.2) {
        tier = 'crit';
        amount = randInt(286_100, 389_400);
      } else {
        tier = 'normal';
        amount = randInt(198_200, 279_800);
      }
      label = pickRandom(NORMAL_SKILLS);
    }

    if (r.cursorMarker === 'laser-dot') {
      vfx.spawnImpact(
        physics.cursorX,
        physics.cursorY,
        enraged ? '#ff3b5c' : palette.impactColor,
        tier === 'savage' || tier === 'directCrit',
      );
    }

    if (shouldSpawnDamageNumber(r.damageNumberMode, enraged, clickCombo)) {
      const dirX = physics.cursorX - physics.x;
      const dirY = physics.cursorY - physics.y;
      const dLen = Math.hypot(dirX, dirY) || 1;
      const textX = physics.cursorX + (dirX / dLen) * 18;
      const textY = Math.min(physics.cursorY, physics.y - 16 * r.scale) - 24 * r.scale;
      vfx.spawnDamageText({
        x: textX,
        y: textY,
        amount,
        tier,
        label,
      });
    }
    audio.playHeadbutt(tier);

    // Only deliberate rapid-spam clicking (9+ clicks in ~2s, with 25s cooldown) auto-triggers squirrel cameo
    if (r.enableSquirrel && clickCombo >= 9 && this.muAutoCooldown <= 0 && !vfx.mu.active && !enraged) {
      this.muAutoCooldown = 25;
      this.onSpecialAction(r, 'summon_mu');
    }
  }

  onSecondaryAction(r: CharacterRuntimeContext): void {
    const { physics, vfx, audio } = r;
    this.provokeFlash = 1.5;
    r.triggerHop(125, 0.18);
    vfx.spawnImpact(physics.x, physics.y - 18 * r.scale, '#62c4ff', false);
    // Light cooldown prevents double-click flicker while ensuring every intentional right-click shows a bubble
    if (r.showBubbles && this.provokeBubbleCooldown <= 0) {
      this.provokeBubbleCooldown = 1.6;
      let idx = Math.floor(Math.random() * PROVOKE_LINES.length);
      if (idx === this.lastProvokeLineIdx && PROVOKE_LINES.length > 1) {
        idx = (idx + 1) % PROVOKE_LINES.length;
      }
      this.lastProvokeLineIdx = idx;
      vfx.setBubble(PROVOKE_LINES[idx], 2.2, r.sm.enrageRemaining > 0);
    }
    audio.playProvoke();
  }

  onRoll(r: CharacterRuntimeContext, _deltaY: number): void {
    if (Math.random() < 0.22) {
      r.vfx.spawnDust(r.physics.x, r.physics.y + 4 * r.scale);
    }
  }

  onDizzy(r: CharacterRuntimeContext): void {
    r.triggerHop(130, -0.2);
    if (r.showBubbles) {
      r.vfx.setBubble('转晕了… 咩…', 1.9);
    }
    r.audio.playDizzy();
  }

  onVolumeChange(r: CharacterRuntimeContext, _level: number, _delta: number, muted: boolean): void {
    const enraged = r.sm.enrageRemaining > 0;
    if (muted) {
      if (r.showBubbles) r.vfx.setBubble('变安静了…', 1.5);
      return;
    }
    r.triggerHop(125, 0.18);
    if (r.showBubbles) {
      r.vfx.setBubble(enraged ? '咩♪（现在很有精神）' : '咩~♪', 1.5, enraged);
    }
    r.audio.playBaa(enraged);
  }

  onSpecialAction(r: CharacterRuntimeContext, action: string): void {
    if (action === 'summon_mu') {
      if (!r.enableSquirrel) return;
      r.vfx.summonMu(r.physics.x, r.physics.y);
      if (r.showBubbles) {
        r.vfx.setBubble('咦，有小松鼠过来了♪', 2.0, false);
      }
      r.audio.playTetherAlert();
    } else if (action === 'calm_yan' || action === 'wipe_reset') {
      r.vfx.dismissMu();
      r.calmDown();
      if (r.showBubbles) {
        r.vfx.setBubble('咦，大家又要重开一把吗？咩~', 2.2);
      }
      r.audio.playBaa(false);
    } else if (action === 'baa') {
      r.triggerHop(135, 0.2);
      if (r.showBubbles) {
        r.vfx.setBubble(r.sm.enrageRemaining > 0 ? '咩♪' : '咩~', 1.6, r.sm.enrageRemaining > 0);
      }
      r.audio.playBaa(r.sm.enrageRemaining > 0);
    }
  }

  render(rc: CharacterRenderContext): void {
    const { ctx, physics, sm, vfx, scale, variantId, time, showDebugRig } = rc;
    const pal = getYanPalette(variantId);
    const enraged = sm.enrageRemaining > 0;
    const isSleep = sm.state === 'sleep';
    const isGraze = sm.state === 'graze';
    const isRoll = sm.state === 'roll';
    const isDizzy = sm.state === 'dizzy';
    const isPrimary = sm.state === 'primary';
    const isDrag = sm.state === 'drag';

    let pitch = 0;
    let roll = physics.bankAngle;
    let lungeX = physics.lungeOffset;
    let yaw = physics.yaw;

    if (isPrimary) {
      const p = clamp(sm.stateTime / 0.34, 0, 1);
      const strike = p < 0.35 ? p / 0.35 : 1 - (p - 0.35) / 0.65;
      pitch = strike * 0.52;
      lungeX = strike * 15;
    } else if (isGraze) {
      pitch = 0.44 + Math.sin(time * 9) * 0.07;
    } else if (isSleep) {
      pitch = 0.16;
    } else if (isRoll) {
      // Crisp full 360° somersault around center of mass with subtle lively bank!
      pitch = physics.rollAngle;
      roll = Math.sin(physics.rollAngle) * 0.16;
    } else if (isDizzy) {
      yaw = physics.yaw + sm.stateTime * 7.2;
      roll = Math.sin(sm.stateTime * 15) * 0.26;
    } else if (isDrag) {
      pitch = 0.2;
      lungeX = 6;
    }

    const breathe = isSleep ? Math.sin(time * 2.4) * 0.05 : Math.sin(time * 4.2) * 0.02;
    // Lift cleanly off the floor during each 360° somersault so head & horns clear the ground!
    const rollPhase = Math.abs(physics.rollAngle) % (Math.PI * 2);
    const rollLift = isRoll ? Math.sin(rollPhase * 0.5) * 13 : 0;
    const effectiveHopZ = isSleep ? -3.5 : physics.hopZ + rollLift;

    const pose: RigPoseTransform = {
      originX: physics.x,
      originY: physics.y,
      yaw,
      pitch,
      roll,
      scale,
      hopZ: effectiveHopZ,
      squash: physics.squash + breathe,
      lungeX,
    };

    const headLocalYaw = isRoll ? 0 : physics.headYaw * 0.45;
    const headPose: RigPoseTransform = {
      ...pose,
      yaw: pose.yaw + headLocalYaw,
    };

    const outlineColor = pal.outline;
    const outlineW = 2.1 * scale;

    // 0. Subtle FF14 Damage Up buff aura ring (authentic to in-game Yan: calm face, ominous buff!)
    if (enraged) {
      this.drawEnrageAura(ctx, physics.x, physics.y + 2 * scale, scale, time, sm.enrageIntensity);
    }

    // 1. Soft Ground Contact Shadow
    const shadowScale = clamp(1 - Math.max(0, effectiveHopZ) / 72, 0.54, 1.06);
    ctx.save();
    ctx.fillStyle = 'rgba(35, 25, 18, 0.22)';
    ctx.beginPath();
    ctx.ellipse(
      physics.x,
      physics.y + 3 * scale,
      20 * scale * shadowScale,
      8.5 * scale * shadowScale,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.restore();

    // 2. True 3D Depth-Aware Rendering across the full 360° circle:
    //   - During normal upright movement (!isRoll):
    //       1) Far horns tuck behind the head & body.
    //       2) Full unified yellow fleece body draws behind the giant dark head (so side views
    //          around yaw=0° / 180° NEVER pop or sandwich the body between head and horn!).
    //       3) Giant dark head + near horns draw cleanly on top of the chest/shoulders.
    //       4) As Yan turns away from the camera (sin(yaw) < -0.20 toward rear -90°), the rear
    //          golden rump smoothly emerges in front of the lower back of the head with ZERO jump!
    //   - During 360° somersaults (isRoll), fall back to true 3D camera `depth` sorting.
    const bodyCenter = projectLocalPoint({ x: -3.2, y: 0, z: 12.6 }, pose);
    const headCenter = projectLocalPoint({ x: 8.8, y: 0, z: 26.8 }, headPose);
    const headCosYaw = Math.cos(headPose.yaw);

    const preparedBody = this.prepareYellowFleeceBody(
      pose,
      time,
      isSleep,
      isRoll,
      isDrag,
      physics.gaitPhase,
      physics.speed,
    );
    const preparedHead = this.prepareGiantYanHead(headPose, headCenter);

    const hornSpecs = ([-1, 1] as const).map((side) => {
      const spec = getHornSpec(side);
      const projected = spec.map((n) => ({
        pt: projectLocalPoint(n.pos, headPose),
        r: n.r * scale,
      }));
      const templeFacing = side * headCosYaw;
      return { side, projected, templeFacing };
    });

    if (isRoll) {
      const layers: DrawLayer[] = [];
      layers.push({
        depth: bodyCenter.depth,
        draw: (c) => this.drawPreparedBody(c, preparedBody, pose, pal, outlineW, outlineColor),
      });
      layers.push({
        depth: headCenter.depth,
        draw: (c) =>
          this.drawPreparedHead(c, preparedHead, headPose, headCenter, pal, outlineW, outlineColor, {
            isSleep,
            isDizzy,
            isPrimary,
            isRoll,
            isBlinking: this.blinkRemaining > 0,
            time,
            headYaw: physics.headYaw,
          }),
      });
      for (const h of hornSpecs) {
        // Keep horns tightly bound to the head's true 3D depth so the body can never sandwich between skull & horn
        const hornDepth = headCenter.depth + (h.templeFacing - 0.14) * 3.2;
        layers.push({
          depth: hornDepth,
          draw: (c) =>
            this.drawSegmentedHorn(c, h.projected, pal, outlineW, outlineColor, scale, h.templeFacing),
        });
      }
      layers.sort((a, b) => a.depth - b.depth);
      for (const layer of layers) {
        layer.draw(ctx);
      }
    } else {
      // 1) Far horns behind head & body
      for (const h of hornSpecs) {
        if (h.templeFacing < 0.14) {
          this.drawSegmentedHorn(ctx, h.projected, pal, outlineW, outlineColor, scale, h.templeFacing);
        }
      }

      // 2) Full unified yellow fleece body (legs, hooves, torso, puff tail)
      this.drawPreparedBody(ctx, preparedBody, pose, pal, outlineW, outlineColor);

      // 3) Giant dark cushion head on top of chest/shoulders
      this.drawPreparedHead(ctx, preparedHead, headPose, headCenter, pal, outlineW, outlineColor, {
        isSleep,
        isDizzy,
        isPrimary,
        isRoll,
        isBlinking: this.blinkRemaining > 0,
        time,
        headYaw: physics.headYaw,
      });

      // 4) Near horns emerging cleanly from near cheek/temple of head
      for (const h of hornSpecs) {
        if (h.templeFacing >= 0.14) {
          this.drawSegmentedHorn(ctx, h.projected, pal, outlineW, outlineColor, scale, h.templeFacing);
        }
      }

      // 5) Seamless 3D rear-rump occlusion overpass as Yan turns away from viewer (sin(yaw) < -0.18 -> -1.0)
      const rearBlend = smoothstep(-0.18, -0.82, Math.sin(pose.yaw));
      if (rearBlend > 0.005 && preparedBody && preparedHead) {
        this.drawRearRumpOverpass(
          ctx,
          preparedBody,
          preparedHead.headPath,
          pose,
          pal,
          outlineW,
          outlineColor,
          rearBlend,
        );
      }
    }

    // Crisp arcade somersault motion swoosh arc while spinning!
    if (isRoll) {
      this.drawRollSwoosh(ctx, physics.x, physics.y - (16 + effectiveHopZ * 0.85) * scale, scale, physics.rollAngle);
    }

    // 3. Dizzy circling stars
    if (isDizzy) {
      this.drawDizzyStars(ctx, headCenter.x, headCenter.y - 19 * scale, scale, time);
    }

    // 4. FF14 Status Buff Badges (Damage Up & Provoke — both can show simultaneously)
    if (enraged) {
      vfx.drawBuffBadge(ctx, physics.x + 28 * scale, physics.y - 42 * scale, 'damageUp', scale, time);
    }
    if (this.provokeFlash > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(this.provokeFlash / 0.5, 0, 1);
      const provokeX = enraged ? physics.x - 28 * scale : physics.x + 28 * scale;
      vfx.drawBuffBadge(ctx, provokeX, physics.y - 42 * scale, 'provoke', scale, time);
      ctx.restore();
    }

    // 5. Optional Developer Debug Rig HUD
    if (showDebugRig) {
      this.drawDebugOverlay(ctx, pose, bodyCenter, headCenter, physics);
    }
  }

  private prepareYellowFleeceBody(
    pose: RigPoseTransform,
    time: number,
    isSleep: boolean,
    isRoll: boolean,
    isDrag: boolean,
    gaitPhase: number,
    speed: number,
  ): {
    bodyPath: Path2D;
    hooves: { pt: ProjectedPoint; topPt: ProjectedPoint }[];
    torsoFront: ProjectedPoint;
    torsoMid: ProjectedPoint;
    torsoRear: ProjectedPoint;
    tailX: number;
    tailY: number;
    rearCapsules: MetaballCapsule[];
    frontCapsules: MetaballCapsule[];
  } | null {
    const scale = pose.scale;
    const gait = gaitPhase * Math.PI * 2;
    const strideAmp = isSleep || isRoll ? 0 : isDrag ? 4.8 : speed > 18 ? clamp(speed / 95, 2.2, 6.0) : 0;
    const liftAmp = isSleep || isRoll ? 0 : isDrag ? 3.2 : speed > 18 ? 4.5 : 0;

    // 1. Compute 4 chubby yellow legs & their tiny dark conical hoof tips
    const legSpecs: ReadonlyArray<{ x: number; y: number; phase: number }> = [
      { x: 5.2, y: 6.8, phase: 0 },
      { x: 5.2, y: -6.8, phase: 0.45 },
      { x: -8.6, y: 6.6, phase: Math.PI },
      { x: -8.6, y: -6.6, phase: Math.PI + 0.45 },
    ];

    const capsules: MetaballCapsule[] = [];
    const frontCapsules: MetaballCapsule[] = [];
    const rearCapsules: MetaballCapsule[] = [];
    const hooves: { pt: ProjectedPoint; topPt: ProjectedPoint }[] = [];

    // Keep all 4 chubby yellow legs & dark hooves clearly visible sticking out during 360° somersaults!
    for (const leg of legSpecs) {
      const swing = isRoll ? (leg.x > 0 ? 2.6 : -2.6) : Math.sin(gait + leg.phase) * strideAmp;
      const lift = isRoll ? -0.8 : Math.max(0, Math.cos(gait + leg.phase)) * liftAmp;

      const hipPt = projectLocalPoint({ x: leg.x, y: leg.y, z: isSleep ? 6.2 : 10.6 }, pose);
      const anklePt = projectLocalPoint(
        {
          x: leg.x + swing,
          y: leg.y,
          z: isSleep ? 4.2 : 3.4 + lift,
        },
        pose,
      );
      const hoofPt = projectLocalPoint(
        {
          x: leg.x + swing,
          y: leg.y,
          z: isSleep ? 2.4 : 0.9 + lift,
        },
        pose,
      );

      const cap: MetaballCapsule = {
        ax: hipPt.x,
        ay: hipPt.y,
        bx: anklePt.x,
        by: anklePt.y,
        r: 4.35 * scale,
      };
      capsules.push(cap);
      if (leg.x > 0) frontCapsules.push(cap);
      else rearCapsules.push(cap);
      hooves.push({ pt: hoofPt, topPt: anklePt });
    }

    // 2. Smooth-union golden fleece torso + round yellow puff tail
    const torsoFront = projectLocalPoint({ x: 3.4, y: 0, z: 12.6 }, pose);
    const torsoMid = projectLocalPoint({ x: -2.8, y: 0, z: 13.4 }, pose);
    const torsoRear = projectLocalPoint({ x: -9.4, y: 0, z: 13.2 }, pose);

    const tailProj = projectLocalPoint({ x: -15.4, y: 0, z: 18.6 }, pose);
    const tailWag = Math.sin(time * 8.5) * 1.1 * scale;
    // Apply strictly bounded elastic lag (<= 2.4px * scale) so the pom-pom tail always stays fused cleanly into the rump!
    let lagX = (this.tailSpring.x - tailProj.x) * 0.25;
    let lagY = (this.tailSpring.y - tailProj.y) * 0.25;
    const lagDist = Math.hypot(lagX, lagY);
    const maxTailLag = 2.4 * scale;
    if (lagDist > maxTailLag && lagDist > 1e-4) {
      const k = maxTailLag / lagDist;
      lagX *= k;
      lagY *= k;
    }
    const tailX = tailProj.x + lagX - Math.sin(pose.yaw) * tailWag;
    const tailY = tailProj.y + lagY + Math.cos(pose.yaw) * tailWag;

    const blobs: MetaballBlob[] = [
      { x: torsoFront.x, y: torsoFront.y, r: 9.6 * scale },
      { x: torsoMid.x, y: torsoMid.y, r: 10.6 * scale },
      { x: torsoRear.x, y: torsoRear.y, r: 9.8 * scale },
      { x: tailX, y: tailY, r: 6.1 * scale },
    ];

    const loops = this.bodyContour.extractLoops(blobs, capsules, 5.2 * scale);
    if (loops.length === 0) return null;

    return {
      bodyPath: buildSmoothLoopsPath(loops),
      hooves,
      torsoFront,
      torsoMid,
      torsoRear,
      tailX,
      tailY,
      rearCapsules,
      frontCapsules,
    };
  }

  private fillYellowFleeceSurface(
    ctx: CanvasRenderingContext2D,
    targetPath: Path2D,
    torsoMid: ProjectedPoint,
    pose: RigPoseTransform,
    pal: YanPalette,
    includeNeckShadow: boolean,
  ): void {
    const scale = pose.scale;

    // Rich sunlit golden-mustard fleece 3D shading
    const grad = ctx.createRadialGradient(
      torsoMid.x - 4 * scale,
      torsoMid.y - 10 * scale,
      2 * scale,
      torsoMid.x,
      torsoMid.y + 4 * scale,
      22 * scale,
    );
    grad.addColorStop(0, pal.woolHighlight);
    grad.addColorStop(0.55, pal.woolBase);
    grad.addColorStop(1, pal.woolShade);
    ctx.fillStyle = grad;
    ctx.fill(targetPath);

    ctx.save();
    ctx.clip(targetPath);

    const rimPt = projectLocalPoint({ x: -3.5, y: 0, z: 18.5 }, pose);
    const rimGrad = ctx.createRadialGradient(
      rimPt.x,
      rimPt.y - 2 * scale,
      1 * scale,
      rimPt.x,
      rimPt.y,
      13 * scale,
    );
    rimGrad.addColorStop(0, pal.woolRim);
    rimGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = rimGrad;
    ctx.beginPath();
    ctx.ellipse(rimPt.x, rimPt.y, 13 * scale, 7.5 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    if (includeNeckShadow) {
      const neckShadow = projectLocalPoint({ x: 6.2, y: 0, z: 15.5 }, pose);
      const nGrad = ctx.createRadialGradient(
        neckShadow.x,
        neckShadow.y,
        1 * scale,
        neckShadow.x,
        neckShadow.y,
        11.5 * scale,
      );
      nGrad.addColorStop(0, 'rgba(56, 36, 10, 0.32)');
      nGrad.addColorStop(1, 'rgba(56, 36, 10, 0)');
      ctx.fillStyle = nGrad;
      ctx.beginPath();
      ctx.arc(neckShadow.x, neckShadow.y, 11.5 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawPreparedBody(
    ctx: CanvasRenderingContext2D,
    body: ReturnType<YanCharacter['prepareYellowFleeceBody']>,
    pose: RigPoseTransform,
    pal: YanPalette,
    outlineW: number,
    outlineColor: string,
  ): void {
    if (!body) return;
    const scale = pose.scale;

    // Draw tiny conical dark hooves poking cleanly from underneath the chubby yellow legs
    body.hooves.sort((a, b) => a.pt.depth - b.pt.depth);
    for (const h of body.hooves) {
      this.drawConicalHoof(ctx, h.topPt, h.pt, pal.hoof, outlineColor, scale);
    }

    ctx.save();
    this.fillYellowFleeceSurface(ctx, body.bodyPath, body.torsoMid, pose, pal, true);

    // Clean unified sticker outer border strictly on bodyPath (never inner clip arcs!)
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = outlineW;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke(body.bodyPath);
    ctx.restore();
  }

  /**
   * Smoothly brings the rear golden rump in front of the lower back of the dark head
   * as Yan turns away from the viewer, eliminating any single-frame depth pop at side/3-4 angles.
   */
  private drawRearRumpOverpass(
    ctx: CanvasRenderingContext2D,
    body: NonNullable<ReturnType<YanCharacter['prepareYellowFleeceBody']>>,
    headPath: Path2D,
    pose: RigPoseTransform,
    pal: YanPalette,
    outlineW: number,
    outlineColor: string,
    rearBlend: number,
  ): void {
    const scale = pose.scale;
    let rearPath: Path2D;

    if (rearBlend >= 0.99) {
      rearPath = body.bodyPath;
    } else {
      const rearBlobs: MetaballBlob[] = [
        { x: body.torsoRear.x, y: body.torsoRear.y, r: 9.8 * scale },
        { x: body.tailX, y: body.tailY, r: 6.1 * scale },
      ];
      // Continuously slide an advancing plush back blob from rump -> mid -> shoulders
      const midWeight = smoothstep(0.0, 0.72, rearBlend);
      if (midWeight > 0.02) {
        const mx = body.torsoRear.x + (body.torsoMid.x - body.torsoRear.x) * midWeight;
        const my = body.torsoRear.y + (body.torsoMid.y - body.torsoRear.y) * midWeight;
        rearBlobs.push({ x: mx, y: my, r: (9.4 + 1.2 * midWeight) * scale });
      }
      const frontWeight = smoothstep(0.42, 1.0, rearBlend);
      if (frontWeight > 0.02) {
        const fx = body.torsoMid.x + (body.torsoFront.x - body.torsoMid.x) * frontWeight;
        const fy = body.torsoMid.y + (body.torsoFront.y - body.torsoMid.y) * frontWeight;
        rearBlobs.push({ x: fx, y: fy, r: (8.2 + 1.4 * frontWeight) * scale });
      }

      const rearCaps =
        rearBlend > 0.75 ? [...body.rearCapsules, ...body.frontCapsules] : body.rearCapsules;
      const loops = this.bodyContour.extractLoops(rearBlobs, rearCaps, 5.2 * scale);
      if (loops.length === 0) return;
      rearPath = buildSmoothLoopsPath(loops);
    }

    // Pass 1: Fill matching golden fleece strictly inside bodyPath (never pokes outside unified body, zero crease!)
    ctx.save();
    ctx.clip(body.bodyPath);
    this.fillYellowFleeceSurface(ctx, rearPath, body.torsoMid, pose, pal, false);
    ctx.restore();

    // Pass 2: Draw crisp sticker border ONLY where the emerging rear rump overlaps the dark head!
    ctx.save();
    ctx.clip(headPath);
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = outlineW;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke(rearPath);
    ctx.restore();
  }

  private drawConicalHoof(
    ctx: CanvasRenderingContext2D,
    ankle: ProjectedPoint,
    tip: ProjectedPoint,
    fill: string,
    outline: string,
    scale: number,
  ): void {
    // Orient each hoof strictly along its projected ankle->tip leg vector so it flips cleanly through 360° rolls!
    let dx = tip.x - ankle.x;
    let dy = tip.y - ankle.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.001) {
      dx = 0;
      dy = 1;
    } else {
      dx /= len;
      dy /= len;
    }
    const nx = -dy;
    const ny = dx;

    const r = 3.0 * scale;
    const tipX = tip.x + dx * 2.0 * scale;
    const tipY = tip.y + dy * 2.0 * scale;

    ctx.save();
    ctx.fillStyle = fill;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1.6 * scale;
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.moveTo(ankle.x + nx * r, ankle.y + ny * r);
    ctx.quadraticCurveTo(
      tip.x + nx * r * 0.45 + dx * 1.2 * scale,
      tip.y + ny * r * 0.45 + dy * 1.2 * scale,
      tipX,
      tipY,
    );
    ctx.quadraticCurveTo(
      tip.x - nx * r * 0.45 + dx * 1.2 * scale,
      tip.y - ny * r * 0.45 + dy * 1.2 * scale,
      ankle.x - nx * r,
      ankle.y - ny * r,
    );
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private prepareGiantYanHead(
    headPose: RigPoseTransform,
    _headCenter: ProjectedPoint,
  ): { headPath: Path2D } | null {
    const scale = headPose.scale;

    // Giant smooth dark twin-lobed cushion head (ENORMOUS & WIDER than yellow body — exact FF14 Yan!)
    const lobeL = projectLocalPoint({ x: 8.8, y: -7.2, z: 27.8 }, headPose);
    const lobeR = projectLocalPoint({ x: 8.8, y: 7.2, z: 27.8 }, headPose);
    const chinC = projectLocalPoint({ x: 9.4, y: 0, z: 23.4 }, headPose);

    const headBlobs: MetaballBlob[] = [
      { x: lobeL.x, y: lobeL.y, r: 12.8 * scale },
      { x: lobeR.x, y: lobeR.y, r: 12.8 * scale },
      { x: chinC.x, y: chinC.y, r: 12.2 * scale },
    ];

    const loops = this.headContour.extractLoops(headBlobs, [], 8.8 * scale);
    if (loops.length === 0) return null;

    return { headPath: buildSmoothLoopsPath(loops) };
  }

  private drawPreparedHead(
    ctx: CanvasRenderingContext2D,
    prepared: { headPath: Path2D } | null,
    headPose: RigPoseTransform,
    headCenter: ProjectedPoint,
    pal: YanPalette,
    outlineW: number,
    outlineColor: string,
    state: {
      isSleep: boolean;
      isDizzy: boolean;
      isPrimary: boolean;
      isRoll: boolean;
      isBlinking: boolean;
      time: number;
      headYaw: number;
    },
  ): void {
    if (!prepared) return;
    const scale = headPose.scale;
    const headPath = prepared.headPath;
    ctx.save();

    // Matte velvety charcoal-brown cushion shading (matching Yan_front.jpg)
    const hGrad = ctx.createRadialGradient(
      headCenter.x - 3.5 * scale,
      headCenter.y - 11.5 * scale,
      2.5 * scale,
      headCenter.x,
      headCenter.y + 4 * scale,
      23 * scale,
    );
    hGrad.addColorStop(0, pal.headHighlight);
    hGrad.addColorStop(0.55, pal.headBase);
    hGrad.addColorStop(1, pal.headShade);
    ctx.fillStyle = hGrad;
    ctx.fill(headPath);

    // Subtle soft velvet crown sheen clipped inside head
    ctx.save();
    ctx.clip(headPath);
    ctx.fillStyle = 'rgba(255, 240, 224, 0.08)';
    ctx.beginPath();
    ctx.ellipse(headCenter.x, headCenter.y - 10.5 * scale, 13.5 * scale, 5.2 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Iconic HUGE Vertical-Oval Staring Eyes plastered flush onto the curved front surface of the head!
    // Pitches naturally with full 360° somersaults using the true pitched 3D surface normal.
    {
      const sinYaw = Math.sin(headPose.yaw);
      const cosYaw = Math.cos(headPose.yaw);
      const cosPitch = Math.cos(headPose.pitch);
      const sinPitch = Math.sin(headPose.pitch);

      const leftEyePt = projectLocalPoint({ x: 18.4, y: -8.3, z: 24.0 }, headPose);
      const rightEyePt = projectLocalPoint({ x: 18.4, y: 8.3, z: 24.0 }, headPose);

      const pNx = 0.86 * cosPitch;
      const pNz = -0.86 * sinPitch;

      const eyes = [
        {
          pt: leftEyePt,
          side: -1 as const,
          facing: (pNx * sinYaw + -0.51 * cosYaw) * 0.927 + pNz * 0.375,
          normalX: pNx * cosYaw - -0.51 * sinYaw,
        },
        {
          pt: rightEyePt,
          side: 1 as const,
          facing: (pNx * sinYaw + 0.51 * cosYaw) * 0.927 + pNz * 0.375,
          normalX: pNx * cosYaw - 0.51 * sinYaw,
        },
      ];

      eyes.sort((a, b) => a.pt.worldY - b.pt.worldY);

      for (const eye of eyes) {
        if (eye.facing <= 0.12) continue;

        const foreshorten = clamp((eye.facing - 0.08) / 0.88, 0.14, 1.0);
        const rx = 6.35 * foreshorten * scale;
        const ry = (6.8 + 0.85 * foreshorten) * scale;
        const tilt = eye.side * -0.06 * foreshorten;

        this.drawSingleYanEye(ctx, {
          x: eye.pt.x,
          y: eye.pt.y,
          rx,
          ry,
          tilt,
          side: eye.side,
          scale,
          pal,
          isSleep: state.isSleep,
          isDizzy: state.isDizzy,
          isPrimary: state.isPrimary,
          isBlinking: state.isBlinking && !state.isRoll,
          time: state.time,
          lookX: clamp(-eye.normalX * 0.14 + Math.cos(state.headYaw) * 0.12, -0.22, 0.22) * rx,
        });
      }
    }
    ctx.restore();

    // Clean smooth outer sticker outline strictly on headPath
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = outlineW;
    ctx.lineJoin = 'round';
    ctx.stroke(headPath);
    ctx.restore();
  }

  private drawSingleYanEye(
    ctx: CanvasRenderingContext2D,
    opts: {
      x: number;
      y: number;
      rx: number;
      ry: number;
      tilt: number;
      side: -1 | 1;
      scale: number;
      pal: YanPalette;
      isSleep: boolean;
      isDizzy: boolean;
      isPrimary: boolean;
      isBlinking: boolean;
      time: number;
      lookX: number;
    },
  ): void {
    const { x, y, rx, ry, tilt, side, scale, pal, isSleep, isDizzy, isBlinking, time, lookX } = opts;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);

    if (isSleep || isBlinking) {
      ctx.strokeStyle = '#dfd8c3';
      ctx.lineWidth = 2.0 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0.8 * scale, rx * 0.82, 0.2, Math.PI - 0.2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (isDizzy) {
      ctx.fillStyle = pal.scleraTop;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(time * 9.5 * side);
      ctx.strokeStyle = '#241a16';
      ctx.lineWidth = 1.45 * scale;
      ctx.beginPath();
      const maxR = Math.min(rx, ry) * 0.85;
      for (let a = 0; a < Math.PI * 3.8; a += 0.22) {
        const rr = (a / (Math.PI * 3.8)) * maxR;
        const sx = Math.cos(a) * rr;
        const sy = Math.sin(a) * rr;
        if (a === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Subtle soft dark orbital socket ring
    ctx.fillStyle = 'rgba(14, 10, 9, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 0.5 * scale, rx + 1.2 * scale, ry + 1.2 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Giant warm ivory-cream sclera oval (always innocent deadpan stare — even with Damage Up buff!)
    const sGrad = ctx.createLinearGradient(0, -ry, 0, ry);
    sGrad.addColorStop(0, pal.scleraTop);
    sGrad.addColorStop(1, pal.scleraBottom);
    ctx.fillStyle = sGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Huge glossy vertical-oval iris/pupil shifted subtly toward top-center (exact FF14 Yan stare!)
    const irisRx = rx * 0.72;
    const irisRy = ry * 0.74;
    const irisX = lookX - side * rx * 0.06;
    const irisY = -ry * 0.12;

    const iGrad = ctx.createLinearGradient(irisX, irisY - irisRy, irisX, irisY + irisRy);
    iGrad.addColorStop(0, pal.eyeIrisTop);
    iGrad.addColorStop(0.75, pal.eyeIrisTop);
    iGrad.addColorStop(1, pal.eyeIrisBottom);
    ctx.fillStyle = iGrad;
    ctx.beginPath();
    ctx.ellipse(irisX, irisY, irisRx, irisRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Soft glossy specular gleam on upper iris (iconic glass-doll sheen from Yan.jpg!)
    const gleamGrad = ctx.createRadialGradient(
      irisX - irisRx * 0.18,
      irisY - irisRy * 0.34,
      0.3 * scale,
      irisX - irisRx * 0.18,
      irisY - irisRy * 0.34,
      irisRx * 0.62,
    );
    gleamGrad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
    gleamGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.38)');
    gleamGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = gleamGrad;
    ctx.beginPath();
    ctx.arc(irisX - irisRx * 0.18, irisY - irisRy * 0.34, irisRx * 0.62, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawSegmentedHorn(
    ctx: CanvasRenderingContext2D,
    nodes: readonly { pt: ProjectedPoint; r: number }[],
    pal: YanPalette,
    outlineW: number,
    outlineColor: string,
    scale: number,
    templeFacing: number,
  ): void {
    const ribbonPts = nodes.map((n) => ({ x: n.pt.x, y: n.pt.y, r: n.r }));
    const root = ribbonPts[0];
    const tip = ribbonPts[ribbonPts.length - 1];

    // Smoothly ramp root cap bulge & socket shadow from 0 at the silhouette crossover to full in side view
    const nearBlend = smoothstep(0.14, 0.72, templeFacing);
    const { path: hornPath, left, right } = buildTaperedRibbonPath(ribbonPts, nearBlend * 0.45);
    ctx.save();

    // Rich 3D cylindrical dusty-burgundy gradient from bright upper arch to deep underside
    const minY = Math.min(root.y, tip.y) - root.r;
    const maxY = Math.max(root.y, tip.y) + root.r;
    const grad = ctx.createLinearGradient(root.x, minY, tip.x, maxY);
    grad.addColorStop(0, pal.hornHighlight);
    grad.addColorStop(0.45, pal.hornBase);
    grad.addColorStop(1, pal.hornShade);
    ctx.fillStyle = grad;
    ctx.fill(hornPath);

    // Clipped curved segment rings + glossy upper sheen + smooth continuous root socket shading
    ctx.save();
    ctx.clip(hornPath);

    if (nearBlend > 0.01) {
      const sockGrad = ctx.createRadialGradient(root.x, root.y, root.r * 0.1, root.x, root.y, root.r * 1.1);
      sockGrad.addColorStop(0, `rgba(30, 18, 18, ${(nearBlend * 0.42).toFixed(3)})`);
      sockGrad.addColorStop(1, 'rgba(30, 18, 18, 0)');
      ctx.fillStyle = sockGrad;
      ctx.beginPath();
      ctx.arc(root.x, root.y, root.r * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Glossy specular ridge along upper arc
    ctx.strokeStyle = pal.hornSpecular;
    ctx.lineWidth = 3.2 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ribbonPts[0].x, ribbonPts[0].y - ribbonPts[0].r * 0.35);
    for (let i = 1; i < ribbonPts.length - 1; i++) {
      ctx.lineTo(ribbonPts[i].x, ribbonPts[i].y - ribbonPts[i].r * 0.32);
    }
    ctx.stroke();

    // 4 crisp curved horn segment creases wrapping across the width of the horn
    for (let i = 1; i < ribbonPts.length - 1; i++) {
      const l = left[i];
      const r = right[i];
      const cur = ribbonPts[i];
      const prev = ribbonPts[i - 1];
      const bx = (cur.x - prev.x) * 0.25;
      const by = (cur.y - prev.y) * 0.25;

      ctx.strokeStyle = pal.hornRib;
      ctx.lineWidth = 1.65 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(l.x, l.y);
      ctx.quadraticCurveTo(cur.x + bx, cur.y + by, r.x, r.y);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 224, 224, 0.22)';
      ctx.lineWidth = 1.1 * scale;
      ctx.beginPath();
      ctx.moveTo(l.x - bx * 0.6, l.y - by * 0.6);
      ctx.quadraticCurveTo(cur.x, cur.y, r.x - bx * 0.6, r.y - by * 0.6);
      ctx.stroke();
    }
    ctx.restore();

    // Unified clean sticker outline strictly on hornPath
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = outlineW;
    ctx.lineJoin = 'round';
    ctx.stroke(hornPath);
    ctx.restore();
  }

  private drawRollSwoosh(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    scale: number,
    rollAngle: number,
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(255, 240, 178, 0.65)';
    ctx.lineWidth = 2.4 * scale;
    ctx.lineCap = 'round';
    const r = 30 * scale;
    ctx.beginPath();
    ctx.arc(0, 0, r, rollAngle - 1.3, rollAngle + 0.35);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.6 * scale;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.84, rollAngle + Math.PI - 1.0, rollAngle + Math.PI + 0.2);
    ctx.stroke();
    ctx.restore();
  }

  private drawEnrageAura(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale: number,
    time: number,
    intensity: number,
  ): void {
    const pulse = 1 + Math.sin(time * 7) * 0.05;
    ctx.save();
    ctx.globalAlpha = 0.42 * intensity;
    const r = 28 * scale * pulse;
    const grad = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
    grad.addColorStop(0, 'rgba(255, 118, 62, 0.34)');
    grad.addColorStop(0.65, 'rgba(220, 48, 56, 0.14)');
    grad.addColorStop(1, 'rgba(220, 48, 56, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.12, r * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 136, 76, 0.72)';
    ctx.lineWidth = 1.6 * scale;
    ctx.setLineDash([6 * scale, 5 * scale]);
    ctx.lineDashOffset = -time * 18;
    ctx.beginPath();
    ctx.ellipse(x, y, 24 * scale * pulse, 10.5 * scale * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawDizzyStars(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    scale: number,
    time: number,
  ): void {
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const a = time * 5.2 + (i * Math.PI * 2) / 3;
      const sx = cx + Math.cos(a) * 16 * scale;
      const sy = cy + Math.sin(a) * 5.5 * scale;
      ctx.fillStyle = i % 2 === 0 ? '#ffe156' : '#fff7c2';
      ctx.strokeStyle = '#332215';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.4 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawDebugOverlay(
    ctx: CanvasRenderingContext2D,
    pose: RigPoseTransform,
    bodyCenter: ProjectedPoint,
    headCenter: ProjectedPoint,
    physics: CharacterRenderContext['physics'],
  ): void {
    const rump = projectLocalPoint({ x: -13.5, y: 0, z: 14.5 }, pose);

    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(physics.x, physics.y);
    ctx.lineTo(physics.cursorX, physics.cursorY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rump.x, rump.y);
    ctx.lineTo(bodyCenter.x, bodyCenter.y);
    ctx.lineTo(headCenter.x, headCenter.y);
    ctx.stroke();

    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(physics.x, physics.y);
    ctx.lineTo(physics.x + physics.vx * 0.08, physics.y + physics.vy * 0.08);
    ctx.stroke();

    for (const pt of [rump, bodyCenter, headCenter]) {
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.font = '600 10.5px ui-monospace, Consolas, monospace';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    const tag = `yaw:${Math.round((wrapAngle(pose.yaw) * 180) / Math.PI)}° z:${Math.round(pose.hopZ)} spd:${Math.round(physics.speed)}`;
    const tw = ctx.measureText(tag).width + 10;
    ctx.fillRect(physics.x - tw / 2, physics.y + 16 * pose.scale, tw, 17);
    ctx.fillStyle = '#6ee7b7';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, physics.x, physics.y + 16 * pose.scale + 8.5);
    ctx.restore();
  }
}
