import type { CatAnimState } from './catCursorRig';
import { MIXED_COMPANION_POOL } from './speciesCatalog';
import type { CompanionMode, SpeciesId } from '../types';

export interface CompanionAgent {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  yaw: number;
  state: CatAnimState;
  stateTime: number;
  idleAction: CatAnimState | null;
  idleSwitchAt: number;
  species: SpeciesId;
  scaleMult: number;
  blinkOffset: number;
}

const CUTE_IDLE_CHOICES: CatAnimState[] = [
  'sit',
  'loaf',
  'groom',
  'knead',
  'tail_chase',
  'scratch_ear',
  'stretch',
  'lie_down',
  'sleep',
];

export function createCompanionAgents(mainX: number, mainY: number): CompanionAgent[] {
  return [
    {
      id: 1,
      x: mainX - 58,
      y: mainY + 26,
      vx: 0,
      vy: 0,
      yaw: 0.4,
      state: 'idle',
      stateTime: 0,
      idleAction: null,
      idleSwitchAt: 4.5,
      species: 'cat',
      scaleMult: 0.68,
      blinkOffset: 0.9,
    },
    {
      id: 2,
      x: mainX + 60,
      y: mainY + 34,
      vx: 0,
      vy: 0,
      yaw: -0.4,
      state: 'idle',
      stateTime: 0,
      idleAction: null,
      idleSwitchAt: 6.2,
      species: 'cat',
      scaleMult: 0.64,
      blinkOffset: 2.1,
    },
  ];
}

export function resolveCompanionSpecies(
  mainSpecies: SpeciesId,
  mode: CompanionMode,
  slotIndex: number
): SpeciesId {
  if (mode === 'mini') return mainSpecies;
  const filtered = MIXED_COMPANION_POOL.filter((s) => s !== mainSpecies);
  return filtered[slotIndex % filtered.length] ?? mainSpecies;
}

export interface StepCompanionParams {
  dt: number;
  elapsed: number;
  agents: CompanionAgent[];
  count: number;
  mainX: number;
  mainY: number;
  mainYaw: number;
  mainSpecies: SpeciesId;
  mode: CompanionMode;
  idleSecs: number;
  speedMult: number;
  sleepEnabled: boolean;
  bowlActive: boolean;
  bowlX: number;
  bowlY: number;
  boundsW?: number;
  boundsH?: number;
  mainScale?: number;
}

export function stepCompanions(p: StepCompanionParams) {
  const active = Math.max(0, Math.min(2, p.count));
  for (let i = 0; i < active; i++) {
    const a = p.agents[i];
    a.species = resolveCompanionSpecies(p.mainSpecies, p.mode, i);

    // Personal target slot behind main pet or in semicircle around Food Bowl
    let goalX: number;
    let goalY: number;
    if (p.bowlActive) {
      const side = i === 0 ? -1 : 1;
      goalX = p.bowlX + side * 46;
      goalY = p.bowlY + 26 + i * 8;
    } else {
      const spread = (i === 0 ? -1 : 1) * 0.92;
      const trailAng = p.mainYaw + Math.PI + spread;
      const trailDist = 66 + i * 16;
      goalX = p.mainX + Math.sin(trailAng) * trailDist;
      goalY = p.mainY + Math.cos(trailAng) * trailDist * 0.72 + 12;
    }

    // Soft separation force so companions never overlap each other or main pet
    let sepX = 0;
    let sepY = 0;
    const dMainX = a.x - p.mainX;
    const dMainY = a.y - p.mainY;
    const dMain = Math.hypot(dMainX, dMainY);
    if (dMain < 52 && dMain > 0.1) {
      sepX += (dMainX / dMain) * (52 - dMain) * 1.4;
      sepY += (dMainY / dMain) * (52 - dMain) * 1.4;
    }
    for (let j = 0; j < active; j++) {
      if (j === i) continue;
      const b = p.agents[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const d = Math.hypot(dx, dy);
      if (d < 46 && d > 0.1) {
        sepX += (dx / d) * (46 - d) * 1.3;
        sepY += (dy / d) * (46 - d) * 1.3;
      }
    }

    const springK = 1 - Math.exp(-p.dt * (5.2 + i * 0.4) * p.speedMult);
    let nx = a.x + (goalX + sepX - a.x) * springK;
    let ny = a.y + (goalY + sepY - a.y) * springK;
    if (p.boundsW && p.boundsH) {
      const eff = Math.max(0.55, p.mainScale ?? 0.7) * a.scaleMult * 1.15;
      const px = Math.ceil(40 * eff);
      const pyTop = Math.ceil(44 * eff);
      const pyBot = Math.ceil(44 * eff);
      nx = Math.max(px, Math.min(p.boundsW - px, nx));
      ny = Math.max(pyTop, Math.min(p.boundsH - pyBot, ny));
    }
    a.vx = (nx - a.x) / Math.max(0.001, p.dt);
    a.vy = (ny - a.y) / Math.max(0.001, p.dt);
    a.x = nx;
    a.y = ny;

    const spd = Math.hypot(a.vx, a.vy);
    if (spd > 24) {
      const tgtYaw = Math.atan2(a.vx, a.vy);
      const diff = Math.atan2(Math.sin(tgtYaw - a.yaw), Math.cos(tgtYaw - a.yaw));
      a.yaw += diff * (1 - Math.exp(-p.dt * 9.5));
    }

    let nextState: CatAnimState = a.state;
    if (spd > 280) {
      nextState = 'run';
      a.idleAction = null;
    } else if (spd > 38) {
      nextState = 'walk';
      a.idleAction = null;
    } else if (p.bowlActive) {
      const bowlDist = Math.hypot(p.bowlX - a.x, p.bowlY - a.y);
      nextState = bowlDist < 68 && Math.floor(p.elapsed / 12 + i) % 2 === 0 ? 'eat' : 'sit';
    } else if (p.sleepEnabled && p.idleSecs > 3.2) {
      if (!a.idleAction || p.elapsed >= a.idleSwitchAt) {
        a.idleAction = CUTE_IDLE_CHOICES[Math.floor((p.elapsed * 3.7 + i * 4.3) % CUTE_IDLE_CHOICES.length)];
        a.idleSwitchAt = p.elapsed + 4.0 + Math.random() * 4.5;
      }
      nextState = a.idleAction;
    } else {
      nextState = 'idle';
      a.idleAction = null;
    }

    if (nextState !== a.state) {
      a.state = nextState;
      a.stateTime = 0;
    } else {
      a.stateTime += p.dt;
    }
  }
}
