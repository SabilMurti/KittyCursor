import type { ToyMode } from '../types';

export type ActiveToyKind = 'yarn' | 'mouse' | 'feather' | 'fish';

export interface YarnNode {
  x: number;
  y: number;
  px: number;
  py: number;
}

export interface ToyState {
  active: ActiveToyKind | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  phase: number;
  cooldown: number;
  // Yarn Verlet trailing string
  stringNodes: YarnNode[];
  // Wind-up mouse flee timer
  windupAngle: number;
  fleeTimer: number;
  // Feather wand anchor
  anchorX: number;
  anchorY: number;
  // Plush fish hug/kick timer
  hugged: boolean;
  // Food bowl (Keep Screen Awake)
  bowlActive: boolean;
  bowlPlacing: boolean;
  bowlX: number;
  bowlY: number;
  bowlFill: number; // 0..1
}

export interface ToyStepInput {
  dt: number;
  elapsed: number;
  viewW: number;
  viewH: number;
  petX: number;
  petY: number;
  petVelX: number;
  petVelY: number;
  petScale: number;
  cursorX: number;
  cursorY: number;
  toyMode: ToyMode;
  onBat?: (nx: number, ny: number) => void;
}

const SURPRISE_POOL: ActiveToyKind[] = ['yarn', 'mouse', 'feather', 'fish'];

export function createToyState(startX: number, startY: number): ToyState {
  const stringNodes: YarnNode[] = [];
  for (let i = 0; i < 10; i++) {
    const sx = startX + 12 + i * 5;
    const sy = startY + 10 + Math.sin(i * 0.7) * 4;
    stringNodes.push({ x: sx, y: sy, px: sx, py: sy });
  }
  return {
    active: null,
    x: startX,
    y: startY,
    vx: 0,
    vy: 0,
    rot: 0,
    phase: 0,
    cooldown: 0,
    stringNodes,
    windupAngle: 0,
    fleeTimer: 0,
    anchorX: startX,
    anchorY: Math.max(40, startY - 90),
    hugged: false,
    bowlActive: false,
    bowlPlacing: false,
    bowlX: startX,
    bowlY: startY,
    bowlFill: 1.0,
  };
}

export function resetToyForMode(toy: ToyState, mode: ToyMode, petX: number, petY: number, viewW: number, viewH: number) {
  if (mode === 'none') {
    toy.active = null;
    toy.hugged = false;
    return;
  }
  const kind: ActiveToyKind =
    mode === 'surprise'
      ? SURPRISE_POOL[Math.floor(Math.random() * SURPRISE_POOL.length)]
      : mode;
  toy.active = kind;
  toy.hugged = false;
  toy.x = Math.max(60, Math.min(viewW - 60, petX + 115));
  toy.y = Math.max(60, Math.min(viewH - 60, petY + 18));
  toy.vx = 0;
  toy.vy = 0;
  toy.cooldown = 0;
  toy.anchorX = toy.x;
  toy.anchorY = Math.max(36, toy.y - 86);
  for (let i = 0; i < toy.stringNodes.length; i++) {
    const sx = toy.x + 12 + i * 5;
    const sy = toy.y + 8 + Math.sin(i * 0.65) * 4;
    toy.stringNodes[i] = { x: sx, y: sy, px: sx, py: sy };
  }
}

export function stepToyPhysics(toy: ToyState, input: ToyStepInput) {
  const { dt, elapsed, viewW, viewH, petX, petY, petVelX, petVelY, petScale, cursorX, cursorY, toyMode } = input;
  if (toy.bowlPlacing) {
    toy.bowlX += (cursorX - toy.bowlX) * (1 - Math.exp(-dt * 24));
    toy.bowlY += (cursorY - toy.bowlY) * (1 - Math.exp(-dt * 24));
  }

  if (toyMode === 'none') {
    toy.active = null;
    return;
  }
  if (!toy.active) {
    resetToyForMode(toy, toyMode, petX, petY, viewW, viewH);
  }
  const kind = toy.active;
  if (!kind) return;

  toy.cooldown = Math.max(0, toy.cooldown - dt);
  toy.phase += dt;

  const pad = 28;
  const dx = toy.x - petX;
  const dy = toy.y - petY;
  const dist = Math.hypot(dx, dy);

  if (kind === 'yarn') {
    if (dist < 46 * Math.max(0.75, petScale) && toy.cooldown <= 0) {
      toy.cooldown = 0.24;
      const nx = dist > 1 ? dx / dist : Math.cos(elapsed * 3.1);
      const ny = dist > 1 ? dy / dist : Math.sin(elapsed * 3.1);
      const kick = 290 + Math.min(260, Math.hypot(petVelX, petVelY) * 0.44);
      toy.vx = nx * kick + petVelX * 0.34;
      toy.vy = ny * kick + petVelY * 0.34;
      input.onBat?.(nx, ny);
    }
    toy.x += toy.vx * dt;
    toy.y += toy.vy * dt;
    const drag = Math.exp(-dt * 2.05);
    toy.vx *= drag;
    toy.vy *= drag;
    if (toy.x < pad) { toy.x = pad; toy.vx = Math.abs(toy.vx) * 0.82; }
    if (toy.x > viewW - pad) { toy.x = viewW - pad; toy.vx = -Math.abs(toy.vx) * 0.82; }
    if (toy.y < pad) { toy.y = pad; toy.vy = Math.abs(toy.vy) * 0.82; }
    if (toy.y > viewH - pad) { toy.y = viewH - pad; toy.vy = -Math.abs(toy.vy) * 0.82; }
    toy.rot += Math.hypot(toy.vx, toy.vy) * dt * (toy.vx >= 0 ? 0.048 : -0.048);

    // 10-node Verlet trailing yarn string
    const nodes = toy.stringNodes;
    if (nodes.length > 0) {
      nodes[0].x = toy.x + Math.cos(toy.rot) * 12;
      nodes[0].y = toy.y + Math.sin(toy.rot) * 12;
      for (let i = 1; i < nodes.length; i++) {
        const n = nodes[i];
        const nvx = (n.x - n.px) * 0.90;
        const nvy = (n.y - n.py) * 0.90;
        n.px = n.x;
        n.py = n.y;
        n.x += nvx;
        n.y += nvy + 14 * dt * dt * 2.4;
      }
      const segLen = 5.4;
      for (let iter = 0; iter < 3; iter++) {
        nodes[0].x = toy.x + Math.cos(toy.rot) * 12;
        nodes[0].y = toy.y + Math.sin(toy.rot) * 12;
        for (let i = 1; i < nodes.length; i++) {
          const a = nodes[i - 1];
          const b = nodes[i];
          const sx = b.x - a.x;
          const sy = b.y - a.y;
          const d = Math.hypot(sx, sy) || 0.001;
          const diff = (d - segLen) / d;
          b.x -= sx * diff;
          b.y -= sy * diff;
        }
      }
    }
  } else if (kind === 'mouse') {
    // Wind-up clockwork mouse scurries & darts away when pet approaches!
    toy.windupAngle += dt * (4 + Math.hypot(toy.vx, toy.vy) * 0.04);
    toy.fleeTimer -= dt;
    if (dist < 110 && toy.fleeTimer <= 0) {
      toy.fleeTimer = 0.65;
      const nx = dist > 1 ? dx / dist : Math.cos(elapsed * 4.7);
      const ny = dist > 1 ? dy / dist : Math.sin(elapsed * 4.7);
      const jitter = (Math.random() - 0.5) * 1.1;
      const ang = Math.atan2(ny, nx) + jitter;
      const spd = 230 + Math.random() * 140;
      toy.vx = Math.cos(ang) * spd;
      toy.vy = Math.sin(ang) * spd;
      if (dist < 52 && toy.cooldown <= 0) {
        toy.cooldown = 0.35;
        input.onBat?.(nx, ny);
      }
    } else if (Math.hypot(toy.vx, toy.vy) < 18 && Math.random() < dt * 0.7) {
      const ang = Math.random() * Math.PI * 2;
      toy.vx = Math.cos(ang) * 95;
      toy.vy = Math.sin(ang) * 95;
    }
    toy.x += toy.vx * dt;
    toy.y += toy.vy * dt;
    const drag = Math.exp(-dt * 2.2);
    toy.vx *= drag;
    toy.vy *= drag;
    if (toy.x < pad) { toy.x = pad; toy.vx = Math.abs(toy.vx) * 0.88; }
    if (toy.x > viewW - pad) { toy.x = viewW - pad; toy.vx = -Math.abs(toy.vx) * 0.88; }
    if (toy.y < pad) { toy.y = pad; toy.vy = Math.abs(toy.vy) * 0.88; }
    if (toy.y > viewH - pad) { toy.y = viewH - pad; toy.vy = -Math.abs(toy.vy) * 0.88; }
    if (Math.hypot(toy.vx, toy.vy) > 10) {
      toy.rot = Math.atan2(toy.vy, toy.vx);
    }
  } else if (kind === 'feather') {
    // Swaying overhead feather wand bouncing gently when batted!
    const targetAx = Math.max(80, Math.min(viewW - 80, petX + 74 * Math.sin(elapsed * 0.55)));
    const targetAy = Math.max(40, Math.min(viewH - 120, petY - 82));
    toy.anchorX += (targetAx - toy.anchorX) * (1 - Math.exp(-dt * 2.0));
    toy.anchorY += (targetAy - toy.anchorY) * (1 - Math.exp(-dt * 2.0));
    const swayX = toy.anchorX + Math.sin(elapsed * 2.8) * 32;
    const swayY = toy.anchorY + 52 + Math.cos(elapsed * 5.6) * 8;
    if (dist < 50 * Math.max(0.75, petScale) && toy.cooldown <= 0) {
      toy.cooldown = 0.35;
      toy.vx = (dx >= 0 ? 1 : -1) * 180;
      toy.vy = -120;
      input.onBat?.(dx >= 0 ? 1 : -1, -0.5);
    }
    toy.x += ((swayX - toy.x) * 8 + toy.vx) * dt;
    toy.y += ((swayY - toy.y) * 8 + toy.vy) * dt;
    toy.vx *= Math.exp(-dt * 6);
    toy.vy *= Math.exp(-dt * 6);
    toy.rot = Math.sin(elapsed * 3.2) * 0.38;
  } else if (kind === 'fish') {
    // Plush fish lies near pet; bats/slides playfully & gets hugged when close!
    toy.hugged = dist < 38 * Math.max(0.75, petScale);
    if (dist < 48 * Math.max(0.75, petScale) && Math.hypot(petVelX, petVelY) > 140 && toy.cooldown <= 0) {
      toy.cooldown = 0.3;
      const nx = dist > 1 ? dx / dist : 1;
      const ny = dist > 1 ? dy / dist : 0;
      toy.vx = nx * 240 + petVelX * 0.25;
      toy.vy = ny * 240 + petVelY * 0.25;
      input.onBat?.(nx, ny);
    }
    toy.x += toy.vx * dt;
    toy.y += toy.vy * dt;
    const drag = Math.exp(-dt * 3.2);
    toy.vx *= drag;
    toy.vy *= drag;
    if (toy.x < pad) { toy.x = pad; toy.vx = Math.abs(toy.vx) * 0.7; }
    if (toy.x > viewW - pad) { toy.x = viewW - pad; toy.vx = -Math.abs(toy.vx) * 0.7; }
    if (toy.y < pad) { toy.y = pad; toy.vy = Math.abs(toy.vy) * 0.7; }
    if (toy.y > viewH - pad) { toy.y = viewH - pad; toy.vy = -Math.abs(toy.vy) * 0.7; }
    toy.rot += (toy.hugged ? Math.sin(elapsed * 10) * 0.14 : toy.vx * 0.002) * dt * 8;
  }
}

export function drawToys2D(ctx: CanvasRenderingContext2D, toy: ToyState, elapsed: number) {
  // 1. Food Bowl (Keep Screen Awake)
  if (toy.bowlActive || toy.bowlPlacing) {
    const bx = toy.bowlX;
    const by = toy.bowlY;
    ctx.save();
    ctx.translate(bx, by);
    if (toy.bowlPlacing) {
      ctx.globalAlpha = 0.85;
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(246, 184, 92, 0.9)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, 2, 24, 15, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Ground shadow
    ctx.fillStyle = 'rgba(12, 12, 20, 0.25)';
    ctx.beginPath();
    ctx.ellipse(0, 6, 19, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    // Sticker rim
    ctx.fillStyle = '#fbf5e9';
    ctx.beginPath();
    ctx.ellipse(0, 1, 19, 12.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Ceramic bowl body
    ctx.fillStyle = '#d96b52';
    ctx.beginPath();
    ctx.ellipse(0, 2, 16, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff5ea';
    ctx.beginPath();
    ctx.ellipse(0, -1, 13.5, 7.6, 0, 0, Math.PI * 2);
    ctx.fill();
    // Kibble pile proportional to bowlFill
    const fill = Math.max(0.15, Math.min(1, toy.bowlFill));
    ctx.fillStyle = '#7d4d2c';
    for (let i = 0; i < Math.round(7 * fill); i++) {
      const a = i * 2.15;
      const rad = i === 0 ? 0 : 4.2 + (i % 2) * 2.2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * rad, -1 + Math.sin(a) * rad * 0.52, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const kind = toy.active;
  if (!kind) return;

  if (kind === 'yarn') {
    // Trailing Verlet string first
    const nodes = toy.stringNodes;
    if (nodes.length > 1) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#fff3e6';
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(nodes[0].x, nodes[0].y);
      for (let i = 1; i < nodes.length; i++) ctx.lineTo(nodes[i].x, nodes[i].y);
      ctx.stroke();
      ctx.strokeStyle = '#e06d53';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(toy.x, toy.y);
    ctx.fillStyle = 'rgba(12,12,20,0.22)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 13, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(toy.rot);
    // Sticker halo
    ctx.fillStyle = '#fff3e6';
    ctx.beginPath();
    ctx.arc(0, 0, 15.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e06d53';
    ctx.beginPath();
    ctx.arc(0, 0, 12.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffd9ba';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, 9.4, -0.7, 2.2);
    ctx.moveTo(-11, -3);
    ctx.quadraticCurveTo(0, 6, 11, -2);
    ctx.moveTo(-9, 7);
    ctx.quadraticCurveTo(1, -6, 10, 6);
    ctx.moveTo(-4, -11);
    ctx.quadraticCurveTo(4, 0, -3, 11);
    ctx.stroke();
    ctx.restore();
  } else if (kind === 'mouse') {
    ctx.save();
    ctx.translate(toy.x, toy.y);
    ctx.fillStyle = 'rgba(12,12,20,0.20)';
    ctx.beginPath();
    ctx.ellipse(0, 8, 13, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(toy.rot);
    // Spinning brass wind-up key
    const keyW = Math.max(1.5, Math.abs(Math.cos(toy.windupAngle)) * 4.5);
    ctx.strokeStyle = '#e5b84b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-4, -6);
    ctx.lineTo(-4, -12);
    ctx.stroke();
    ctx.fillStyle = '#f4d06f';
    ctx.beginPath();
    ctx.ellipse(-4, -13, keyW, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
    // Tail
    ctx.strokeStyle = '#e2a3ad';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.quadraticCurveTo(-18, Math.sin(elapsed * 8) * 5, -22, 3);
    ctx.stroke();
    // Sticker halo + mouse body
    ctx.fillStyle = '#fbf5e9';
    ctx.beginPath();
    ctx.ellipse(0, 0, 13.5, 9.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9ca3af';
    ctx.beginPath();
    ctx.ellipse(0, 0, 11, 7.4, 0, 0, Math.PI * 2);
    ctx.fill();
    // Ears
    ctx.fillStyle = '#d1d5db';
    ctx.beginPath();
    ctx.arc(4, -6, 3.6, 0, Math.PI * 2);
    ctx.arc(4, 6, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f3a6b0';
    ctx.beginPath();
    ctx.arc(4, -6, 1.8, 0, Math.PI * 2);
    ctx.arc(4, 6, 1.8, 0, Math.PI * 2);
    ctx.fill();
    // Pink nose
    ctx.fillStyle = '#f27f84';
    ctx.beginPath();
    ctx.arc(10.5, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (kind === 'feather') {
    ctx.save();
    // String from floating wand tip
    ctx.strokeStyle = 'rgba(251, 245, 233, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(toy.anchorX, toy.anchorY - 18);
    ctx.quadraticCurveTo((toy.anchorX + toy.x) * 0.5, (toy.anchorY + toy.y) * 0.5, toy.x, toy.y - 6);
    ctx.stroke();
    // Tiny wood wand handle
    ctx.strokeStyle = '#c48f5a';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(toy.anchorX - 18, toy.anchorY - 34);
    ctx.lineTo(toy.anchorX, toy.anchorY - 18);
    ctx.stroke();
    // Fluffy colorful feather
    ctx.translate(toy.x, toy.y);
    ctx.rotate(toy.rot);
    ctx.fillStyle = '#fbf5e9';
    ctx.beginPath();
    ctx.ellipse(0, 4, 9.5, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6ec4c7';
    ctx.beginPath();
    ctx.ellipse(-2, 4, 6.2, 12.6, -0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f4a261';
    ctx.beginPath();
    ctx.ellipse(2.5, 5, 5.2, 11.4, 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fbf5e9';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(0, 14);
    ctx.stroke();
    ctx.restore();
  } else if (kind === 'fish') {
    ctx.save();
    ctx.translate(toy.x, toy.y);
    ctx.fillStyle = 'rgba(12,12,20,0.20)';
    ctx.beginPath();
    ctx.ellipse(0, 8, 16, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(toy.rot);
    // Sticker halo
    ctx.fillStyle = '#fbf5e9';
    ctx.beginPath();
    ctx.ellipse(1, 0, 16.5, 10.5, 0, 0, Math.PI * 2);
    ctx.moveTo(-12, 0);
    ctx.lineTo(-22, -9);
    ctx.lineTo(-22, 9);
    ctx.closePath();
    ctx.fill();
    // Tail fin
    ctx.fillStyle = '#5c9ec9';
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(-19, -7);
    ctx.lineTo(-19, 7);
    ctx.closePath();
    ctx.fill();
    // Plush blue fish body
    ctx.fillStyle = '#73b3dd';
    ctx.beginPath();
    ctx.ellipse(1, 0, 13.5, 8.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d9eefb';
    ctx.beginPath();
    ctx.ellipse(1, 3, 10.5, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    // Cute stitched eye
    ctx.fillStyle = '#1e2c3a';
    ctx.beginPath();
    ctx.arc(8.5, -1.8, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5c9ec9';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-2, -6);
    ctx.lineTo(-4, 5);
    ctx.moveTo(3, -6.8);
    ctx.lineTo(1, 4.5);
    ctx.stroke();
    ctx.restore();
  }
}
