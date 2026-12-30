import { clamp, easeOutBack, easeOutCubic, randRange } from './math';

export interface DamageTextParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  text: string;
  label?: string;
  tier: 'normal' | 'crit' | 'directCrit' | 'savage';
  age: number;
  duration: number;
}

export interface PuffParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  age: number;
  duration: number;
  kind: 'dust' | 'spark' | 'zzz' | 'steam' | 'grass' | 'heart' | 'ring';
  text?: string;
  rotation: number;
  rotVel: number;
}

export interface SpeechBubble {
  text: string;
  age: number;
  duration: number;
  urgent: boolean;
}

/**
 * M6S "Mu" (松鼠) cameo actor that scurries in near Yan to trigger the
 * infamous tether + permanent Damage Up buff mechanic.
 */
export interface MuCameo {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: 'approach' | 'tether' | 'flee';
  age: number;
  fleeAngle: number;
}

export class VfxSystem {
  private damageTexts: DamageTextParticle[] = [];
  private particles: PuffParticle[] = [];
  private bubble: SpeechBubble | null = null;
  readonly mu: MuCameo = {
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    phase: 'approach',
    age: 0,
    fleeAngle: 0,
  };

  spawnDamageText(opts: {
    x: number;
    y: number;
    amount: number;
    tier: DamageTextParticle['tier'];
    label?: string;
  }): void {
    const formatted = opts.amount.toLocaleString('en-US');
    const suffix = opts.tier === 'savage' ? '!!' : opts.tier === 'directCrit' ? '!!' : opts.tier === 'crit' ? '!' : '';
    const prefix =
      opts.tier === 'savage'
        ? '直击暴击 '
        : opts.tier === 'directCrit'
          ? '直击暴击 '
          : opts.tier === 'crit'
            ? '暴击 '
            : '';

    this.damageTexts.push({
      x: opts.x + randRange(-14, 14),
      y: opts.y - 14 + randRange(-6, 6),
      vx: randRange(-18, 18),
      vy: opts.tier === 'savage' ? -56 : -44,
      text: `${prefix}${formatted}${suffix}`,
      label: opts.label,
      tier: opts.tier,
      age: 0,
      duration: opts.tier === 'savage' ? 1.15 : 0.95,
    });

    // Keep pool bounded for stress clicks
    if (this.damageTexts.length > 24) {
      this.damageTexts.shift();
    }
  }

  clearDamageTexts(): void {
    this.damageTexts.length = 0;
  }

  spawnImpact(x: number, y: number, color: string, intense = false): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      radius: intense ? 34 : 22,
      color,
      age: 0,
      duration: intense ? 0.42 : 0.3,
      kind: 'ring',
      rotation: 0,
      rotVel: 0,
    });

    const count = intense ? 11 : 6;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + randRange(-0.25, 0.25);
      const spd = randRange(intense ? 90 : 55, intense ? 210 : 125);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 16,
        radius: randRange(2.4, intense ? 5.2 : 3.8),
        color: i % 2 === 0 ? color : '#fff7d6',
        age: 0,
        duration: randRange(0.28, 0.46),
        kind: 'spark',
        rotation: ang,
        rotVel: randRange(-6, 6),
      });
    }
  }

  spawnDust(x: number, y: number, color = 'rgba(235, 224, 200, 0.78)'): void {
    this.particles.push({
      x: x + randRange(-7, 7),
      y: y + randRange(-3, 5),
      vx: randRange(-20, 20),
      vy: randRange(-26, -8),
      radius: randRange(3.2, 6.4),
      color,
      age: 0,
      duration: randRange(0.35, 0.55),
      kind: 'dust',
      rotation: 0,
      rotVel: 0,
    });
  }

  spawnRageSteam(x: number, y: number): void {
    this.particles.push({
      x: x + randRange(-14, 14),
      y: y - 16 + randRange(-6, 4),
      vx: randRange(-24, 24),
      vy: randRange(-64, -36),
      radius: randRange(4.2, 7.5),
      color: Math.random() > 0.35 ? '#ff5147' : '#ffcf5c',
      age: 0,
      duration: randRange(0.45, 0.72),
      kind: 'steam',
      rotation: 0,
      rotVel: 0,
    });
  }

  spawnZzz(x: number, y: number): void {
    this.particles.push({
      x: x + randRange(-4, 8),
      y: y - 22,
      vx: randRange(10, 20),
      vy: randRange(-28, -18),
      radius: randRange(11, 15),
      color: '#a8c6ff',
      age: 0,
      duration: 1.5,
      kind: 'zzz',
      text: Math.random() > 0.4 ? 'Z' : 'z',
      rotation: randRange(-0.18, 0.18),
      rotVel: randRange(-0.3, 0.3),
    });
  }

  spawnGrassMunch(x: number, y: number): void {
    for (let i = 0; i < 3; i++) {
      this.particles.push({
        x: x + randRange(-6, 6),
        y: y + randRange(-2, 4),
        vx: randRange(-28, 28),
        vy: randRange(-42, -16),
        radius: randRange(2.5, 4),
        color: i === 0 ? '#78c850' : '#a7e063',
        age: 0,
        duration: randRange(0.35, 0.55),
        kind: 'grass',
        rotation: randRange(0, Math.PI),
        rotVel: randRange(-8, 8),
      });
    }
  }

  setBubble(text: string, duration = 2.6, urgent = false): void {
    this.bubble = {
      text,
      age: 0,
      duration,
      urgent,
    };
  }

  clearBubble(): void {
    this.bubble = null;
  }

  summonMu(petX: number, petY: number): void {
    const angle = randRange(0, Math.PI * 2);
    const startDist = 148;
    this.mu.active = true;
    this.mu.x = petX + Math.cos(angle) * startDist;
    this.mu.y = petY + Math.sin(angle) * startDist;
    this.mu.vx = 0;
    this.mu.vy = 0;
    this.mu.phase = 'approach';
    this.mu.age = 0;
    this.mu.fleeAngle = angle + Math.PI * 0.25;
  }

  dismissMu(): void {
    this.mu.active = false;
  }

  update(dt: number, petX: number, petY: number, onMuTethered?: () => void): void {
    // Update floating combat text
    for (let i = this.damageTexts.length - 1; i >= 0; i--) {
      const d = this.damageTexts[i];
      d.age += dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vy *= Math.exp(-2.8 * dt);
      d.vx *= Math.exp(-4.0 * dt);
      if (d.age >= d.duration) {
        this.damageTexts.splice(i, 1);
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.rotVel * dt;
      if (p.kind === 'spark' || p.kind === 'grass') {
        p.vy += 260 * dt;
      }
      if (p.age >= p.duration) {
        this.particles.splice(i, 1);
      }
    }
    if (this.particles.length > 140) {
      this.particles.splice(0, this.particles.length - 140);
    }

    // Speech bubble timer
    if (this.bubble) {
      this.bubble.age += dt;
      if (this.bubble.age >= this.bubble.duration) {
        this.bubble = null;
      }
    }

    // Update M6S Mu cameo lifecycle
    if (this.mu.active) {
      this.mu.age += dt;
      const dx = petX - this.mu.x;
      const dy = petY - this.mu.y;
      const dist = Math.hypot(dx, dy);

      if (this.mu.phase === 'approach') {
        if (dist > 56) {
          const speed = 260;
          this.mu.vx = (dx / dist) * speed;
          this.mu.vy = (dy / dist) * speed;
          this.mu.x += this.mu.vx * dt;
          this.mu.y += this.mu.vy * dt;
        } else {
          this.mu.phase = 'tether';
          this.mu.age = 0;
          onMuTethered?.();
        }
      } else if (this.mu.phase === 'tether') {
        // Orbit nervously around Yan while tether crackles
        const orbitAng = Math.atan2(this.mu.y - petY, this.mu.x - petX) + dt * 2.4;
        const targetX = petX + Math.cos(orbitAng) * 58;
        const targetY = petY + Math.sin(orbitAng) * 52;
        this.mu.x += (targetX - this.mu.x) * Math.min(1, dt * 8);
        this.mu.y += (targetY - this.mu.y) * Math.min(1, dt * 8);
        if (this.mu.age > 2.3) {
          this.mu.phase = 'flee';
          this.mu.age = 0;
          this.mu.fleeAngle = Math.atan2(this.mu.y - petY, this.mu.x - petX);
        }
      } else {
        const fleeSpeed = 360;
        this.mu.x += Math.cos(this.mu.fleeAngle) * fleeSpeed * dt;
        this.mu.y += Math.sin(this.mu.fleeAngle) * fleeSpeed * dt;
        if (this.mu.age > 0.95) {
          this.mu.active = false;
        }
      }
    }
  }

  renderUnder(ctx: CanvasRenderingContext2D, petX: number, petY: number): void {
    // Render M6S Mu & crackling purple danger tether underneath foreground text
    if (this.mu.active) {
      if (this.mu.phase === 'tether') {
        this.drawDangerTether(ctx, petX, petY - 12, this.mu.x, this.mu.y - 6);
      }
      this.drawMuActor(ctx);
    }

    // Ground dust & shockwave rings
    for (const p of this.particles) {
      if (p.kind !== 'dust' && p.kind !== 'ring') continue;
      const t = clamp(p.age / p.duration, 0, 1);
      const alpha = 1 - t;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.kind === 'dust') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * (0.7 + t * 0.8), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, 3.5 * (1 - t));
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * easeOutCubic(t), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  renderOver(
    ctx: CanvasRenderingContext2D,
    petX: number,
    petY: number,
    scale: number,
    showDamageNumbers: boolean,
    showBubbles = true,
  ): void {
    // Sparks, steam, grass, Zzz
    for (const p of this.particles) {
      if (p.kind === 'dust' || p.kind === 'ring') continue;
      const t = clamp(p.age / p.duration, 0, 1);
      const alpha = 1 - t * t;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);

      if (p.kind === 'spark') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -p.radius * 1.4);
        ctx.lineTo(p.radius * 0.55, 0);
        ctx.lineTo(0, p.radius * 1.4);
        ctx.lineTo(-p.radius * 0.55, 0);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'steam') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius * (0.7 + t * 0.7), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'grass') {
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.radius, -p.radius * 0.4, p.radius * 2, p.radius * 0.8);
      } else if (p.kind === 'zzz' && p.text) {
        ctx.font = `800 ${Math.round(p.radius * (0.85 + t * 0.35))}px ui-rounded, "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(20, 26, 48, 0.85)';
        ctx.strokeText(p.text, 0, 0);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, 0, 0);
      }
      ctx.restore();
    }

    // FF14 Floating Combat Damage Numbers
    if (showDamageNumbers) {
      for (const d of this.damageTexts) {
        const t = clamp(d.age / d.duration, 0, 1);
        const popScale = t < 0.16 ? easeOutBack(t / 0.16) : 1;
        const fade = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;

        ctx.save();
        ctx.globalAlpha = clamp(fade, 0, 1);
        ctx.translate(d.x, d.y);
        ctx.scale(popScale, popScale);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        if (d.label) {
          ctx.font = '700 10.5px "Segoe UI", "Microsoft YaHei", sans-serif';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(24, 14, 12, 0.9)';
          ctx.strokeText(d.label, 0, -16);
          ctx.fillStyle = d.tier === 'savage' ? '#ff9ea3' : '#ffe3a3';
          ctx.fillText(d.label, 0, -16);
        }

        const fontSize =
          d.tier === 'savage' ? 23 : d.tier === 'directCrit' ? 19 : d.tier === 'crit' ? 16.5 : 14.5;
        ctx.font = `italic 900 ${fontSize}px "Segoe UI", "Trebuchet MS", "Microsoft YaHei", sans-serif`;
        ctx.lineJoin = 'round';
        ctx.lineWidth = d.tier === 'savage' ? 5 : 4;
        ctx.strokeStyle = d.tier === 'savage' ? '#400612' : '#2a120a';
        ctx.strokeText(d.text, 0, 0);

        const grad = ctx.createLinearGradient(0, -fontSize * 0.55, 0, fontSize * 0.55);
        if (d.tier === 'savage') {
          grad.addColorStop(0, '#fff7cc');
          grad.addColorStop(0.45, '#ff6b4a');
          grad.addColorStop(1, '#ff1f4b');
        } else if (d.tier === 'directCrit') {
          grad.addColorStop(0, '#fffbe0');
          grad.addColorStop(0.5, '#ffcf40');
          grad.addColorStop(1, '#ff6a24');
        } else if (d.tier === 'crit') {
          grad.addColorStop(0, '#fffbe8');
          grad.addColorStop(1, '#ffbd45');
        } else {
          grad.addColorStop(0, '#ffffff');
          grad.addColorStop(1, '#ffd9a8');
        }
        ctx.fillStyle = grad;
        ctx.fillText(d.text, 0, 0);
        ctx.restore();
      }
    }

    // Comic speech bubble above pet
    if (showBubbles && this.bubble) {
      this.drawSpeechBubble(ctx, petX, petY - 48 * scale, this.bubble);
    }
  }

  /**
   * Draws an FF14-style pointed status buff icon (e.g. Damage Up / Provoke)
   */
  drawBuffBadge(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    kind: 'damageUp' | 'provoke',
    scale: number,
    pulse: number,
  ): void {
    const s = (1 + Math.sin(pulse * 8) * 0.06) * scale;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);

    // Classic FF14 upward-pointed buff crest shape
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(10, -7);
    ctx.lineTo(10, 9);
    ctx.lineTo(-10, 9);
    ctx.lineTo(-10, -7);
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, -13, 0, 9);
    if (kind === 'damageUp') {
      grad.addColorStop(0, '#ff8e47');
      grad.addColorStop(0.55, '#d62828');
      grad.addColorStop(1, '#6b0f1a');
    } else {
      grad.addColorStop(0, '#72c8ff');
      grad.addColorStop(0.55, '#2b6cb0');
      grad.addColorStop(1, '#1a365d');
    }
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = kind === 'damageUp' ? '#ffe08a' : '#d6f1ff';
    ctx.stroke();

    // Inner glyph
    ctx.fillStyle = '#fff9e6';
    if (kind === 'damageUp') {
      // Bold upward blade/arrow
      ctx.beginPath();
      ctx.moveTo(0, -8.5);
      ctx.lineTo(5.5, -1);
      ctx.lineTo(2.4, -1);
      ctx.lineTo(2.4, 5.5);
      ctx.lineTo(-2.4, 5.5);
      ctx.lineTo(-2.4, -1);
      ctx.lineTo(-5.5, -1);
      ctx.closePath();
      ctx.fill();
    } else {
      // Exclamation / aggro mark
      ctx.fillRect(-1.8, -7, 3.6, 8);
      ctx.beginPath();
      ctx.arc(0, 4.5, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawDangerTether(
    ctx: CanvasRenderingContext2D,
    ax: number,
    ay: number,
    bx: number,
    by: number,
  ): void {
    const t = performance.now() * 0.015;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(208, 42, 255, 0.35)';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();

    // Crackling magenta lightning tether
    ctx.strokeStyle = '#ff6bfa';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    const segs = 8;
    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const jitter = i === 0 || i === segs ? 0 : Math.sin(t + i * 2.3) * 6;
      const nx = -(by - ay);
      const ny = bx - ax;
      const len = Math.hypot(nx, ny) || 1;
      const px = ax + (bx - ax) * f + (nx / len) * jitter;
      const py = ay + (by - ay) * f + (ny / len) * jitter;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawMuActor(ctx: CanvasRenderingContext2D): void {
    const { x, y, age, phase } = this.mu;
    const bounce = Math.abs(Math.sin(age * 16)) * 6;
    const fade = phase === 'flee' ? clamp(1 - age / 0.95, 0, 1) : 1;

    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(x, y);

    // Shadow
    ctx.fillStyle = 'rgba(30, 18, 12, 0.25)';
    ctx.beginPath();
    ctx.ellipse(0, 6, 11, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, -bounce);

    // Fluffy squirrel tail
    ctx.fillStyle = '#2d1e15';
    ctx.beginPath();
    ctx.arc(-10, -6, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b97b49';
    ctx.beginPath();
    ctx.arc(-10, -6, 6.4, 0, Math.PI * 2);
    ctx.fill();

    // Round Mu body
    ctx.fillStyle = '#2d1e15';
    ctx.beginPath();
    ctx.arc(0, -2, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8d5b34';
    ctx.beginPath();
    ctx.arc(0, -2, 8.8, 0, Math.PI * 2);
    ctx.fill();

    // Round mouse ears
    for (const ex of [-5.5, 5.5]) {
      ctx.fillStyle = '#2d1e15';
      ctx.beginPath();
      ctx.arc(ex, -10.5, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d99e6c';
      ctx.beginPath();
      ctx.arc(ex, -10.5, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Tiny beady eyes
    ctx.fillStyle = '#18100d';
    ctx.beginPath();
    ctx.arc(3, -3, 1.8, 0, Math.PI * 2);
    ctx.arc(-1.5, -3, 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Label tag "松鼠"
    ctx.font = '700 10px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(20, 12, 10, 0.85)';
    ctx.strokeText('松鼠', 0, -20);
    ctx.fillStyle = '#ffb5ff';
    ctx.fillText('松鼠', 0, -20);

    ctx.restore();
  }

  private drawSpeechBubble(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    bubble: SpeechBubble,
  ): void {
    const t = clamp(bubble.age / bubble.duration, 0, 1);
    const enter = t < 0.14 ? easeOutBack(t / 0.14) : 1;
    const alpha = t > 0.82 ? 1 - (t - 0.82) / 0.18 : 1;

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.translate(x, y);
    ctx.scale(enter, enter);

    ctx.font = '700 12.5px "Segoe UI", "Microsoft YaHei", sans-serif';
    const textW = ctx.measureText(bubble.text).width;
    const padX = 11;
    const w = Math.max(44, textW + padX * 2);
    const h = 28;
    const rx = -w / 2;
    const ry = -h;

    ctx.fillStyle = bubble.urgent ? '#2d0c16' : 'rgba(255, 252, 244, 0.96)';
    ctx.strokeStyle = bubble.urgent ? '#ff4f6d' : '#2e221b';
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.roundRect(rx, ry, w, h, 10);
    ctx.fill();
    ctx.stroke();

    // Pointer tail
    ctx.beginPath();
    ctx.moveTo(-5, 0);
    ctx.lineTo(0, 6);
    ctx.lineTo(5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Clean seam inside tail
    ctx.fillRect(-4.2, -2, 8.4, 3);

    ctx.fillStyle = bubble.urgent ? '#ffd6de' : '#2e221b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(bubble.text, 0, ry + h * 0.52);
    ctx.restore();
  }
}
