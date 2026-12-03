/**
 * Billar: simulación del juego (sin DOM ni canvas).
 *
 * Mesa de 7 pies con medidas reales en milímetros, física con paso fijo,
 * reglas de bola 8 (modo Solo y contra la CPU) y la inteligencia de la CPU.
 * Este archivo funciona en el navegador (window.BillarCore) y en Node
 * (require), lo que permite simular partidas sin pantalla.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BillarCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STEP = 1 / 240;
  const TAU = Math.PI * 2;

  // Zona de juego (dentro de las bandas) en milímetros.
  const TABLE = {
    width: 1980,
    height: 990,
    ballRadius: 28.5,
    // Banda de goma y madera alrededor de la zona de juego (solo para dibujar).
    cushion: 40,
    rail: 115,
    // Apertura de las troneras medida desde la esquina, mitad de la central y fondo de las mandíbulas.
    cornerMouth: 78,
    sideMouth: 60,
    jaw: 45
  };
  TABLE.headX = TABLE.width / 4;
  TABLE.footX = TABLE.width * 3 / 4;

  const PHYSICS = {
    ballRestitution: 0.95,
    cushionRestitution: 0.78,
    cushionGrip: 0.96,
    // Deslizamiento (bola sin rodar), rodadura y rozamiento proporcional a la velocidad.
    slideFriction: 1960,
    rollFriction: 160,
    drag: 0.35,
    stopSpeed: 6,
    minSpeed: 120,
    maxSpeed: 6500,
    // Ninguna bola avanza más de esto por subpaso: así no atraviesa a otra ni una banda.
    maxMove: TABLE.ballRadius * 0.4,
    fallTime: 0.28,
    maxShotTime: 60
  };

  // Distancia de arrastre (en mm de mesa) que da la fuerza máxima.
  const PULL_MAX = 400;

  const LEVELS = {
    facil: { name: 'Fácil', aimError: 1.8, powerError: 0.14, sims: 0, powers: [1], positional: false, think: 1.0, sloppy: 0.35 },
    normal: { name: 'Normal', aimError: 0.7, powerError: 0.06, sims: 6, powers: [1, 1.3], positional: false, think: 0.9, sloppy: 0 },
    dificil: { name: 'Difícil', aimError: 0.2, powerError: 0.03, sims: 12, powers: [1, 1.3, 0.85], positional: true, think: 0.8, sloppy: 0 }
  };

  const BLACK = 8;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  // Generador pseudoaleatorio con semilla (mulberry32).
  function createRandom(seed) {
    let state = seed >>> 0;
    return function random() {
      state = (state + 0x6D2B79F5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Aproximación a una normal (media 0, desviación ~1).
  function gaussian(random) {
    return (random() + random() + random() + random() - 2) * 1.73;
  }

  const groupOf = id => (id >= 1 && id <= 7 ? 'lisas' : id >= 9 && id <= 15 ? 'rayadas' : null);

  /* --- Geometría de la mesa --- */

  const { width: W, height: H, ballRadius: R, cornerMouth: C, sideMouth: M, jaw: J } = TABLE;

  // Troneras: centro y radio de captura; «aim» es el punto al que apunta la CPU.
  const POCKETS = [
    { x: -12, y: -12, r: 48, aimX: 22, aimY: 22, side: false },
    { x: W / 2, y: -22, r: 44, aimX: W / 2, aimY: -5, side: true },
    { x: W + 12, y: -12, r: 48, aimX: W - 22, aimY: 22, side: false },
    { x: -12, y: H + 12, r: 48, aimX: 22, aimY: H - 22, side: false },
    { x: W / 2, y: H + 22, r: 44, aimX: W / 2, aimY: H + 5, side: true },
    { x: W + 12, y: H + 12, r: 48, aimX: W - 22, aimY: H - 22, side: false }
  ];

  // Bandas (nariz de la goma) y mandíbulas de las troneras como segmentos.
  const SEGMENTS = [
    [C, 0, W / 2 - M, 0], [W / 2 + M, 0, W - C, 0],
    [C, H, W / 2 - M, H], [W / 2 + M, H, W - C, H],
    [0, C, 0, H - C], [W, C, W, H - C],
    [C, 0, C - J, -J], [0, C, -J, C - J],
    [W - C, 0, W - C + J, -J], [W, C, W + J, C - J],
    [C, H, C - J, H + J], [0, H - C, -J, H - C + J],
    [W - C, H, W - C + J, H + J], [W, H - C, W + J, H - C + J],
    [W / 2 - M, 0, W / 2 - M, -J], [W / 2 + M, 0, W / 2 + M, -J],
    [W / 2 - M, H, W / 2 - M, H + J], [W / 2 + M, H, W / 2 + M, H + J]
  ].map(([ax, ay, bx, by]) => {
    const length = Math.hypot(bx - ax, by - ay);
    return { ax, ay, bx, by, tx: (bx - ax) / length, ty: (by - ay) / length, length };
  });

  function createBall(id, x, y) {
    return { id, x, y, vx: 0, vy: 0, wx: 0, wy: 0, state: 'table', fall: 0, pocket: -1 };
  }

  // Triángulo de 15 con la negra en el centro y una lisa y una rayada en las esquinas de atrás.
  function rackBalls(random) {
    const gap = 0.15;
    const dx = (2 * R + gap) * Math.sqrt(3) / 2;
    const dy = 2 * R + gap;
    const slots = [];
    for (let row = 0; row < 5; row++) {
      for (let j = 0; j <= row; j++) {
        slots.push({ x: TABLE.footX + row * dx, y: H / 2 + (j - row / 2) * dy });
      }
    }
    const shuffle = list => {
      for (let i = list.length - 1; i > 0; i--) {
        const k = Math.floor(random() * (i + 1));
        [list[i], list[k]] = [list[k], list[i]];
      }
      return list;
    };
    const solids = shuffle([1, 2, 3, 4, 5, 6, 7]);
    const stripes = shuffle([9, 10, 11, 12, 13, 14, 15]);
    const corners = random() < 0.5 ? [solids.pop(), stripes.pop()] : [stripes.pop(), solids.pop()];
    const rest = shuffle(solids.concat(stripes));
    const order = [];
    slots.forEach((slot, index) => {
      if (index === 4) order.push(BLACK);
      else if (index === 10) order.push(corners[0]);
      else if (index === 14) order.push(corners[1]);
      else order.push(rest.pop());
    });
    const balls = [createBall(0, TABLE.headX, H / 2)];
    slots.forEach((slot, index) => {
      balls.push(createBall(order[index], slot.x + (random() - 0.5) * 0.1, slot.y + (random() - 0.5) * 0.1));
    });
    balls.sort((a, b) => a.id - b.id);
    return balls;
  }

  function cloneBalls(balls) {
    return balls.map(ball => ({ ...ball }));
  }

  /* --- Física --- */

  // Rozamiento con el paño: la bola golpeada desliza hasta rodar (5/7 de su velocidad) y luego frena.
  function applyFriction(ball, h) {
    let slipX = ball.vx - ball.wx;
    let slipY = ball.vy - ball.wy;
    const slip = Math.hypot(slipX, slipY);
    if (slip > 1e-6) {
      const change = PHYSICS.slideFriction * h;
      if (slip <= 3.5 * change) {
        ball.vx = ball.wx = (5 * ball.vx + 2 * ball.wx) / 7;
        ball.vy = ball.wy = (5 * ball.vy + 2 * ball.wy) / 7;
      } else {
        slipX /= slip;
        slipY /= slip;
        ball.vx -= change * slipX;
        ball.vy -= change * slipY;
        ball.wx += 2.5 * change * slipX;
        ball.wy += 2.5 * change * slipY;
      }
    }
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed > 0) {
      const factor = Math.max(0, speed - (PHYSICS.rollFriction + PHYSICS.drag * speed) * h) / speed;
      ball.vx *= factor;
      ball.vy *= factor;
    }
    const spin = Math.hypot(ball.wx, ball.wy);
    if (spin > 0) {
      const factor = Math.max(0, spin - (PHYSICS.rollFriction + PHYSICS.drag * spin) * h) / spin;
      ball.wx *= factor;
      ball.wy *= factor;
    }
    if (Math.hypot(ball.vx, ball.vy) < PHYSICS.stopSpeed && Math.hypot(ball.wx, ball.wy) < PHYSICS.stopSpeed) {
      ball.vx = ball.vy = ball.wx = ball.wy = 0;
    }
  }

  function collideBalls(world) {
    const { balls } = world;
    const minDistance = 2 * R;
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.state !== 'table') continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.state !== 'table') continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const distanceSq = dx * dx + dy * dy;
        if (distanceSq >= minDistance * minDistance) continue;
        let distance = Math.sqrt(distanceSq);
        if (distance < 1e-6) {
          dx = 1;
          dy = 0;
          distance = 1e-6;
        }
        const nx = dx / distance;
        const ny = dy / distance;
        const overlap = (minDistance - distance) / 2;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;
        const approach = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (approach >= 0) continue;
        const impulse = -(1 + PHYSICS.ballRestitution) * approach / 2;
        a.vx -= impulse * nx;
        a.vy -= impulse * ny;
        b.vx += impulse * nx;
        b.vy += impulse * ny;
        if (world.firstHit === null) {
          if (a.id === 0) world.firstHit = b.id;
          else if (b.id === 0) world.firstHit = a.id;
        }
        if (world.events && -approach > 25) {
          world.events.push({ type: 'hit', speed: -approach, x: a.x + nx * R, y: a.y + ny * R });
        }
      }
    }
  }

  function collideCushions(world) {
    for (const ball of world.balls) {
      if (ball.state !== 'table') continue;
      // Lejos de las bandas no hace falta mirar los segmentos.
      if (ball.x > R + 1 && ball.x < W - R - 1 && ball.y > R + 1 && ball.y < H - R - 1) continue;
      for (const segment of SEGMENTS) {
        const px = ball.x - segment.ax;
        const py = ball.y - segment.ay;
        const along = clamp(px * segment.tx + py * segment.ty, 0, segment.length);
        let nx = px - along * segment.tx;
        let ny = py - along * segment.ty;
        const distance = Math.hypot(nx, ny);
        if (distance >= R || distance < 1e-6) continue;
        nx /= distance;
        ny /= distance;
        ball.x += nx * (R - distance);
        ball.y += ny * (R - distance);
        const normal = ball.vx * nx + ball.vy * ny;
        if (normal >= 0) continue;
        const e = PHYSICS.cushionRestitution;
        const grip = PHYSICS.cushionGrip;
        const tangentX = ball.vx - normal * nx;
        const tangentY = ball.vy - normal * ny;
        ball.vx = tangentX * grip - e * normal * nx;
        ball.vy = tangentY * grip - e * normal * ny;
        const spinNormal = ball.wx * nx + ball.wy * ny;
        ball.wx = (ball.wx - spinNormal * nx) * grip - e * spinNormal * nx;
        ball.wy = (ball.wy - spinNormal * ny) * grip - e * spinNormal * ny;
        if (world.events && -normal > 40) {
          world.events.push({ type: 'cushion', speed: -normal, x: ball.x - nx * R, y: ball.y - ny * R });
        }
      }
    }
  }

  function pocketBall(world, ball, pocketIndex) {
    ball.pocket = pocketIndex;
    world.pocketed.push(ball.id);
    if (ball.id === 0) world.cueScratch = true;
    if (world.instant) {
      ball.state = 'pocketed';
      ball.vx = ball.vy = ball.wx = ball.wy = 0;
    } else {
      ball.state = 'falling';
      ball.fall = 0;
      if (world.events) {
        const speed = Math.hypot(ball.vx, ball.vy);
        world.events.push({ type: 'pocket', id: ball.id, pocket: pocketIndex, speed });
      }
    }
  }

  function checkPockets(world) {
    for (const ball of world.balls) {
      if (ball.state !== 'table') continue;
      let caught = -1;
      for (let i = 0; i < POCKETS.length; i++) {
        const pocket = POCKETS[i];
        const dx = ball.x - pocket.x;
        const dy = ball.y - pocket.y;
        if (dx * dx + dy * dy < pocket.r * pocket.r) {
          caught = i;
          break;
        }
      }
      // Red de seguridad: una bola fuera de la mesa cae en la tronera más cercana.
      if (caught === -1 && (ball.x < -R || ball.x > W + R || ball.y < -R || ball.y > H + R)) {
        let best = Infinity;
        POCKETS.forEach((pocket, index) => {
          const distance = Math.hypot(ball.x - pocket.x, ball.y - pocket.y);
          if (distance < best) {
            best = distance;
            caught = index;
          }
        });
      }
      if (caught !== -1) pocketBall(world, ball, caught);
    }
  }

  function updateFalling(world, dt) {
    for (const ball of world.balls) {
      if (ball.state !== 'falling') continue;
      const pocket = POCKETS[ball.pocket];
      const pull = Math.min(1, dt * 14);
      ball.x += (pocket.x - ball.x) * pull;
      ball.y += (pocket.y - ball.y) * pull;
      ball.fall += dt / PHYSICS.fallTime;
      if (ball.fall >= 1) {
        ball.fall = 1;
        ball.state = 'pocketed';
        ball.vx = ball.vy = ball.wx = ball.wy = 0;
      }
    }
  }

  function stepWorld(world, dt) {
    let fastest = 0;
    for (const ball of world.balls) {
      if (ball.state !== 'table') continue;
      fastest = Math.max(fastest, Math.abs(ball.vx), Math.abs(ball.vy));
    }
    const substeps = Math.max(1, Math.ceil(fastest * 1.42 * dt / PHYSICS.maxMove));
    const h = dt / substeps;
    for (let i = 0; i < substeps; i++) {
      for (const ball of world.balls) {
        if (ball.state !== 'table') continue;
        applyFriction(ball, h);
        ball.x += ball.vx * h;
        ball.y += ball.vy * h;
      }
      collideBalls(world);
      collideCushions(world);
      checkPockets(world);
    }
    updateFalling(world, dt);
  }

  function isSettled(balls) {
    return balls.every(ball => ball.state === 'pocketed'
      || (ball.state === 'table' && ball.vx === 0 && ball.vy === 0 && ball.wx === 0 && ball.wy === 0));
  }

  // Simula un tiro sobre una copia de las bolas (para la CPU).
  function simulateShot(balls, angle, speed, maxTime = 14) {
    const world = { balls: cloneBalls(balls), firstHit: null, pocketed: [], cueScratch: false, events: null, instant: true };
    const cue = world.balls.find(ball => ball.id === 0);
    cue.vx = Math.cos(angle) * speed;
    cue.vy = Math.sin(angle) * speed;
    cue.wx = cue.wy = 0;
    const dt = 1 / 120;
    let time = 0;
    while (time < maxTime) {
      stepWorld(world, dt);
      time += dt;
      if (isSettled(world.balls)) break;
    }
    return { balls: world.balls, firstHit: world.firstHit, pocketed: world.pocketed, cueScratch: world.cueScratch, cue };
  }

  /* --- Fuerza --- */

  // La fuerza crece más despacio al principio para afinar los tiros suaves.
  function powerToSpeed(power) {
    return PHYSICS.minSpeed + (PHYSICS.maxSpeed - PHYSICS.minSpeed) * Math.pow(clamp(power, 0, 1), 1.5);
  }

  function speedToPower(speed) {
    return Math.pow(clamp((speed - PHYSICS.minSpeed) / (PHYSICS.maxSpeed - PHYSICS.minSpeed), 0, 1), 1 / 1.5);
  }

  // Velocidad que conserva una bola golpeada (sin rodar aún) tras recorrer «distance».
  function speedAfter(speed, distance) {
    const ball = createBall(-1, 0, 0);
    ball.vx = speed;
    const h = 1 / 120;
    while (ball.x < distance) {
      applyFriction(ball, h);
      if (ball.vx <= 0) return 0;
      ball.x += ball.vx * h;
    }
    return ball.vx;
  }

  // Velocidad mínima para que una bola parada recorra «distance» y llegue con «arrive».
  function speedFor(distance, arrive) {
    let low = 0;
    let high = PHYSICS.maxSpeed * 2;
    for (let i = 0; i < 22; i++) {
      const middle = (low + high) / 2;
      if (speedAfter(middle, distance) >= arrive) high = middle;
      else low = middle;
    }
    return high;
  }

  /* --- Apuntado --- */

  // Primera bola o banda que encuentra la blanca en la dirección dada.
  function castCue(balls, cue, angle) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let bestT = Infinity;
    let hitBall = null;
    for (const ball of balls) {
      if (ball.id === 0 || ball.state !== 'table') continue;
      const ox = cue.x - ball.x;
      const oy = cue.y - ball.y;
      const b = ox * dx + oy * dy;
      const c = ox * ox + oy * oy - 4 * R * R;
      const discriminant = b * b - c;
      if (discriminant < 0) continue;
      const t = -b - Math.sqrt(discriminant);
      if (t > -1 && t < bestT) {
        bestT = Math.max(0, t);
        hitBall = ball;
      }
    }
    let hitSegment = null;
    for (const segment of SEGMENTS) {
      const t = sweepSegment(cue.x, cue.y, dx, dy, segment);
      if (t < bestT) {
        bestT = t;
        hitBall = null;
        hitSegment = segment;
      }
    }
    if (!Number.isFinite(bestT)) bestT = W * 1.2;
    const x = cue.x + dx * bestT;
    const y = cue.y + dy * bestT;
    const result = { x, y, distance: bestT, ball: hitBall ? hitBall.id : null, cushion: Boolean(hitSegment) };
    if (hitBall) {
      const nx = (hitBall.x - x) / (2 * R);
      const ny = (hitBall.y - y) / (2 * R);
      const along = dx * nx + dy * ny;
      result.targetX = nx;
      result.targetY = ny;
      result.targetPower = along;
      result.cueX = dx - along * nx;
      result.cueY = dy - along * ny;
    }
    return result;
  }

  // Momento en que un círculo de radio R que avanza desde (x, y) toca el segmento.
  function sweepSegment(x, y, dx, dy, segment) {
    let best = Infinity;
    const nx = -segment.ty;
    const ny = segment.tx;
    const offset = (x - segment.ax) * nx + (y - segment.ay) * ny;
    const speed = dx * nx + dy * ny;
    const side = offset >= 0 ? 1 : -1;
    if (speed * side < 0) {
      const t = (side * R - offset) / speed;
      if (t >= 0) {
        const along = (x + dx * t - segment.ax) * segment.tx + (y + dy * t - segment.ay) * segment.ty;
        if (along >= 0 && along <= segment.length) best = t;
      }
    }
    for (const [px, py] of [[segment.ax, segment.ay], [segment.bx, segment.by]]) {
      const ox = x - px;
      const oy = y - py;
      const b = ox * dx + oy * dy;
      const c = ox * ox + oy * oy - R * R;
      const discriminant = b * b - c;
      if (discriminant < 0) continue;
      const t = -b - Math.sqrt(discriminant);
      if (t >= 0 && t < best) best = t;
    }
    return best;
  }

  // ¿Hay alguna bola (salvo las excluidas) a menos de «clearance» del segmento?
  function isBlocked(balls, ax, ay, bx, by, exclude, clearance) {
    const length = Math.hypot(bx - ax, by - ay);
    if (length < 1e-6) return false;
    const tx = (bx - ax) / length;
    const ty = (by - ay) / length;
    for (const ball of balls) {
      if (ball.state !== 'table' || exclude.includes(ball.id)) continue;
      const px = ball.x - ax;
      const py = ball.y - ay;
      const along = clamp(px * tx + py * ty, 0, length);
      if (Math.hypot(px - along * tx, py - along * ty) < clearance) return true;
    }
    return false;
  }

  function isInsideKitchen(x, y) {
    return x >= R && x <= TABLE.headX && y >= R && y <= H - R;
  }

  function isFree(balls, x, y, ignore) {
    return balls.every(ball => ball.state !== 'table' || ball.id === ignore
      || Math.hypot(ball.x - x, ball.y - y) >= 2 * R + 0.5);
  }

  // Hueco libre más cercano al punto, dentro de la zona dada.
  function findFreeSpot(balls, x, y, area, ignore) {
    const inside = (px, py) => px >= area.minX && px <= area.maxX && py >= area.minY && py <= area.maxY;
    if (inside(x, y) && isFree(balls, x, y, ignore)) return { x, y };
    for (let ring = 1; ring < 60; ring++) {
      const radius = ring * R * 0.6;
      const count = 8 + ring * 4;
      for (let k = 0; k < count; k++) {
        const angle = (k / count) * TAU;
        const px = x + Math.cos(angle) * radius;
        const py = y + Math.sin(angle) * radius;
        if (inside(px, py) && isFree(balls, px, py, ignore)) return { x: px, y: py };
      }
    }
    return { x, y };
  }

  const KITCHEN = { minX: R, maxX: TABLE.headX, minY: R, maxY: H - R };
  const WHOLE_TABLE = { minX: R, maxX: W - R, minY: R, maxY: H - R };

  /* --- CPU --- */

  // Tiros directos bola→tronera posibles desde una posición de la blanca.
  function findDirectShots(balls, cueX, cueY, targets) {
    const shots = [];
    for (const id of targets) {
      const target = balls[id];
      if (!target || target.state !== 'table') continue;
      POCKETS.forEach((pocket, pocketIndex) => {
        let ux = pocket.aimX - target.x;
        let uy = pocket.aimY - target.y;
        const toPocket = Math.hypot(ux, uy);
        if (toPocket < 1) return;
        ux /= toPocket;
        uy /= toPocket;
        // En las centrales la bola debe entrar bastante de frente.
        if (pocket.side && Math.abs(uy) < 0.5) return;
        const ghostX = target.x - ux * 2 * R;
        const ghostY = target.y - uy * 2 * R;
        if (ghostX < R || ghostX > W - R || ghostY < R || ghostY > H - R) return;
        let ax = ghostX - cueX;
        let ay = ghostY - cueY;
        const toGhost = Math.hypot(ax, ay);
        if (toGhost < 1) return;
        ax /= toGhost;
        ay /= toGhost;
        const cut = ax * ux + ay * uy;
        if (cut < 0.2) return;
        if (isBlocked(balls, cueX, cueY, ghostX, ghostY, [0, id], 2 * R - 0.5)) return;
        if (isBlocked(balls, target.x, target.y, pocket.aimX, pocket.aimY, [0, id], 2 * R - 0.5)) return;
        shots.push({
          target: id,
          pocket: pocketIndex,
          angle: Math.atan2(ay, ax),
          cut,
          toGhost,
          toPocket,
          cueX,
          cueY,
          score: toGhost * 0.35 + toPocket + (1 / (cut * cut) - 1) * 650
        });
      });
    }
    return shots.sort((a, b) => a.score - b.score);
  }

  // Fuerza para que la bola objetivo llegue a la tronera con algo de margen.
  function powerForShot(shot) {
    const objectSpeed = speedFor(shot.toPocket + 160, 150);
    const impact = objectSpeed / (shot.cut * (1 + PHYSICS.ballRestitution) / 2);
    const speed = speedFor(shot.toGhost, impact) * 1.05;
    return clamp(speedToPower(speed), 0.12, 1);
  }

  function kitchenSpots(balls) {
    const spots = [];
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 6; j++) {
        const x = R + 30 + (TABLE.headX - R - 30) * (i / 3);
        const y = R + 40 + (H - 2 * R - 80) * (j / 5);
        if (isFree(balls, x, y, 0)) spots.push({ x, y });
      }
    }
    return spots;
  }

  /**
   * Plan de tiro de la CPU. Es un generador: cada simulación cede el control
   * para que la partida no se congele mientras «piensa».
   */
  function* planShot(game, levelKey, random) {
    const level = LEVELS[levelKey] || LEVELS.normal;
    const player = game.turn;
    const balls = game.balls;
    const cue = balls[0];
    const targets = game.legalTargets(player);
    const withNoise = plan => {
      plan.angle += gaussian(random) * level.aimError * Math.PI / 180;
      plan.power = clamp(plan.power * (1 + gaussian(random) * level.powerError), 0.08, 1);
      return plan;
    };

    if (game.isBreak) {
      const y = H / 2 + (random() - 0.5) * 240;
      const x = TABLE.headX - 10;
      const apex = balls.filter(ball => ball.id !== 0).reduce((a, b) => (a.x < b.x ? a : b));
      return withNoise({
        cue: game.ballInHand ? { x, y } : null,
        angle: Math.atan2(apex.y - y + (random() - 0.5) * 8, apex.x - x),
        power: 0.92 + random() * 0.08
      });
    }

    const spots = game.ballInHand ? kitchenSpots(balls) : [{ x: cue.x, y: cue.y }];
    let shots = [];
    for (const spot of spots) {
      const placed = game.ballInHand ? balls.map(ball => (ball.id === 0 ? { ...ball, x: spot.x, y: spot.y } : ball)) : balls;
      shots = shots.concat(findDirectShots(placed, spot.x, spot.y, targets));
    }
    shots.sort((a, b) => a.score - b.score);

    const toPlan = shot => ({
      cue: game.ballInHand ? { x: shot.cueX, y: shot.cueY } : null,
      angle: shot.angle,
      power: powerForShot(shot)
    });

    if (shots.length && level.sims === 0) {
      let pick = 0;
      if (random() < level.sloppy) pick = Math.min(shots.length - 1, 1 + Math.floor(random() * 3));
      return withNoise(toPlan(shots[pick]));
    }

    // Valora el resultado simulado de un tiro.
    const evaluate = (result, plan) => {
      const ownGroup = game.groups[player];
      const before = game.remainingFor(player);
      if (result.cueScratch) return -100;
      if (result.firstHit === null || !targets.includes(result.firstHit)) return -80;
      if (result.pocketed.includes(BLACK)) return before === 0 ? 1000 : -1000;
      let value = 0;
      for (const id of result.pocketed) {
        if (id === 0) continue;
        if (game.mode === 'solo' || (ownGroup ? groupOf(id) === ownGroup : true)) value += 100;
        else value -= 25;
      }
      if (level.positional && value > 0) {
        const next = game.legalTargetsFor(result.balls, player, result.pocketed);
        const follow = findDirectShots(result.balls, result.cue.x, result.cue.y, next);
        value += follow.length ? 30 - Math.min(25, follow[0].score / 80) : 0;
      }
      return value + plan.power * 2;
    };

    const simulateFrom = plan => {
      const start = plan.cue ? balls.map(ball => (ball.id === 0 ? { ...ball, x: plan.cue.x, y: plan.cue.y } : ball)) : balls;
      return simulateShot(start, plan.angle, powerToSpeed(plan.power));
    };

    let best = null;
    for (const shot of shots.slice(0, level.sims)) {
      for (const factor of level.powers) {
        const plan = toPlan(shot);
        plan.power = clamp(plan.power * factor, 0.1, 1);
        const value = evaluate(simulateFrom(plan), plan);
        if (!best || value > best.value) best = { plan, value };
        yield;
      }
    }
    if (best && best.value > 50) return withNoise(best.plan);

    // Sin tiro claro: toque seguro a una bola propia, comprobado con la simulación.
    const origin = game.ballInHand ? findFreeSpot(balls, TABLE.headX * 0.6, H / 2, KITCHEN, 0) : cue;
    const safeties = [];
    for (const id of targets) {
      const target = balls[id];
      const base = Math.atan2(target.y - origin.y, target.x - origin.x);
      for (const offset of [0, -0.04, 0.04, -0.09, 0.09]) safeties.push(base + offset);
    }
    for (let k = 0; k < 24; k++) safeties.push((k / 24) * TAU);
    for (const angle of safeties.slice(0, 40)) {
      for (const power of [0.35, 0.55]) {
        const plan = { cue: game.ballInHand ? { x: origin.x, y: origin.y } : null, angle, power };
        const value = evaluate(simulateFrom(plan), plan);
        if (!best || value > best.value) best = { plan, value };
        yield;
      }
      if (best && best.value > 0) break;
    }
    return withNoise(best ? best.plan : { cue: null, angle: random() * TAU, power: 0.5 });
  }

  /* --- Partida --- */

  /**
   * options.mode: 'solo' o 'cpu'; options.level: 'facil', 'normal' o 'dificil';
   * options.demo: la CPU juega contra sí misma (fondo del menú y vídeo).
   */
  function createGame(options = {}) {
    const mode = options.mode === 'cpu' || options.demo ? 'cpu' : 'solo';
    const level = LEVELS[options.level] ? options.level : 'normal';
    const demo = Boolean(options.demo);
    const seed = options.seed === undefined ? Math.floor(Math.random() * 4294967296) : options.seed;
    const random = createRandom(seed);
    const players = demo ? ['cpu', 'cpu'] : mode === 'cpu' ? ['human', 'cpu'] : ['human'];
    const world = { balls: rackBalls(random), firstHit: null, pocketed: [], cueScratch: false, events: [], instant: false };

    const game = {
      mode,
      level,
      demo,
      seed,
      players,
      balls: world.balls,
      events: world.events,
      // Fases: aim (esperando tiro), moving (bolas en movimiento), over (fin).
      phase: 'aim',
      turn: 0,
      ballInHand: true,
      isBreak: true,
      shotsLeft: 1,
      groups: [null, null],
      shots: [0, 0],
      fouls: [0, 0],
      potted: [0, 0],
      time: 0,
      endTime: 0,
      shotTime: 0,
      winner: null,
      overReason: null,
      cpu: null,
      stepCount: 0,
      shot: null
    };

    const tableBalls = () => game.balls.filter(ball => ball.state === 'table');
    const opponent = player => (players.length === 1 ? player : 1 - player);

    // Bolas que el jugador puede tocar primero.
    function legalTargetsFor(balls, player, alsoGone = []) {
      const onTable = balls.filter(ball => ball.state === 'table' && ball.id !== 0 && !alsoGone.includes(ball.id));
      const group = mode === 'solo' ? null : game.groups[player];
      const own = onTable.filter(ball => ball.id !== BLACK && (!group || groupOf(ball.id) === group));
      if (own.length) return own.map(ball => ball.id);
      return onTable.filter(ball => ball.id === BLACK).map(ball => ball.id);
    }

    game.legalTargetsFor = legalTargetsFor;
    game.legalTargets = player => legalTargetsFor(game.balls, player);

    // Bolas que le quedan al jugador antes de la negra.
    game.remainingFor = player => {
      const group = mode === 'solo' ? null : game.groups[player];
      return tableBalls().filter(ball => ball.id !== 0 && ball.id !== BLACK && (!group || groupOf(ball.id) === group)).length;
    };

    game.isHumanTurn = () => players[game.turn] === 'human';
    game.isCpuTurn = () => players[game.turn] === 'cpu';
    game.canAim = () => game.phase === 'aim' && game.isHumanTurn();
    game.predict = angle => castCue(game.balls, game.balls[0], angle);

    game.canPlaceCue = (x, y) => game.ballInHand && isInsideKitchen(x, y) && isFree(game.balls, x, y, 0);

    // Bola en mano: coloca la blanca en la cabecera (la deja donde estaba si no cabe).
    game.placeCue = (x, y) => {
      if (game.phase !== 'aim' || !game.ballInHand) return false;
      const px = clamp(x, KITCHEN.minX, KITCHEN.maxX);
      const py = clamp(y, KITCHEN.minY, KITCHEN.maxY);
      if (!isFree(game.balls, px, py, 0)) return false;
      game.balls[0].x = px;
      game.balls[0].y = py;
      return true;
    };

    game.shoot = (angle, power) => {
      if (game.phase !== 'aim' || game.balls[0].state !== 'table') return false;
      const speed = powerToSpeed(power);
      const cue = game.balls[0];
      cue.vx = Math.cos(angle) * speed;
      cue.vy = Math.sin(angle) * speed;
      cue.wx = cue.wy = 0;
      world.firstHit = null;
      world.pocketed = [];
      world.cueScratch = false;
      game.shot = {
        player: game.turn,
        isBreak: game.isBreak,
        targets: game.legalTargets(game.turn),
        remaining: game.remainingFor(game.turn)
      };
      game.shots[game.turn]++;
      game.ballInHand = false;
      game.phase = 'moving';
      game.shotTime = 0;
      game.cpu = null;
      game.events.push({ type: 'shot', power, player: game.turn });
      return true;
    };

    function respot(ball, x, y, area) {
      const spot = findFreeSpot(game.balls, x, y, area, ball.id);
      ball.x = spot.x;
      ball.y = spot.y;
      ball.vx = ball.vy = ball.wx = ball.wy = 0;
      ball.state = 'table';
      ball.fall = 0;
      ball.pocket = -1;
    }

    function finish(winner, reason) {
      game.phase = 'over';
      game.winner = winner;
      game.overReason = reason;
      game.endTime = game.time;
      game.events.push({ type: 'over', winner, reason, player: game.shot.player });
    }

    // Aplica las reglas al terminar el tiro.
    function endShot() {
      const shot = game.shot;
      const player = shot.player;
      const rival = opponent(player);
      const pocketed = world.pocketed.filter(id => id !== 0);
      const objectBalls = pocketed.filter(id => id !== BLACK);

      let foul = null;
      if (world.cueScratch) foul = 'scratch';
      else if (world.firstHit === null) foul = 'miss';
      else if (!shot.isBreak && !shot.targets.includes(world.firstHit)) foul = 'wrong';

      game.potted[player] += objectBalls.length;

      if (pocketed.includes(BLACK)) {
        if (shot.isBreak) {
          respot(game.balls[BLACK], TABLE.footX, H / 2, WHOLE_TABLE);
          game.events.push({ type: 'respot', id: BLACK });
        } else if (!foul && shot.remaining === 0) {
          finish(player, 'black');
          return;
        } else {
          if (world.cueScratch) respot(game.balls[0], TABLE.headX, H / 2, KITCHEN);
          finish(players.length === 1 ? null : rival, foul ? 'black-foul' : 'black-early');
          return;
        }
      }

      // Mesa abierta: la primera bola metida sin falta (después del saque) decide los grupos.
      if (mode === 'cpu' && !foul && !shot.isBreak && !game.groups[player] && objectBalls.length) {
        const group = groupOf(objectBalls[0]);
        game.groups[player] = group;
        game.groups[rival] = group === 'lisas' ? 'rayadas' : 'lisas';
        game.events.push({ type: 'group', player, group });
      }

      const ownGroup = game.groups[player];
      const scored = objectBalls.some(id => mode === 'solo' || shot.isBreak || !ownGroup || groupOf(id) === ownGroup);

      game.isBreak = false;
      if (world.cueScratch) respot(game.balls[0], TABLE.headX, H / 2, KITCHEN);

      if (foul) {
        game.fouls[player]++;
        game.events.push({ type: 'foul', reason: foul, player });
        if (mode === 'solo') {
          // Sin rival, la falta cuesta 2 tiros; la blanca vuelve a la cabecera si ha entrado.
          game.shots[player] += 2;
          game.ballInHand = world.cueScratch;
          game.shotsLeft = 1;
        } else {
          game.turn = rival;
          game.shotsLeft = 2;
          game.ballInHand = true;
          const cue = game.balls[0];
          if (!world.cueScratch && !isInsideKitchen(cue.x, cue.y)) respot(cue, TABLE.headX, H / 2, KITCHEN);
          game.events.push({ type: 'turn', player: rival, shots: 2, ballInHand: true });
        }
      } else if (!scored && mode === 'cpu') {
        if (game.shotsLeft > 1) {
          game.shotsLeft--;
          game.events.push({ type: 'turn', player, shots: game.shotsLeft, ballInHand: false, again: true });
        } else {
          game.turn = rival;
          game.shotsLeft = 1;
          game.events.push({ type: 'turn', player: rival, shots: 1, ballInHand: false });
        }
      }
      game.phase = 'aim';
      game.cpu = null;
    }

    function runCpu(dt) {
      const levelKey = demo ? (game.turn === 0 ? 'normal' : 'dificil') : level;
      const settings = LEVELS[levelKey];
      if (!game.cpu) {
        game.cpu = { stage: 'think', time: 0, planner: planShot(game, levelKey, random), plan: null, angle: 0, power: 0 };
      }
      const cpu = game.cpu;
      cpu.time += dt;
      if (cpu.stage === 'think') {
        if (!cpu.plan && game.stepCount % 4 === 0) {
          const next = cpu.planner.next();
          if (next.done) cpu.plan = next.value;
        }
        if (cpu.plan && cpu.time >= settings.think) {
          if (cpu.plan.cue) game.placeCue(cpu.plan.cue.x, cpu.plan.cue.y);
          cpu.stage = 'aim';
          cpu.time = 0;
          cpu.angle = cpu.plan.angle;
          cpu.power = cpu.plan.power;
        }
      } else if (cpu.time >= 0.9) {
        game.shoot(cpu.angle, cpu.power);
      }
    }

    game.step = dt => {
      game.stepCount++;
      if (game.phase !== 'over') game.time += dt;
      if (game.phase === 'moving') {
        stepWorld(world, dt);
        game.shotTime += dt;
        if (game.shotTime > PHYSICS.maxShotTime) {
          game.balls.forEach(ball => {
            ball.vx = ball.vy = ball.wx = ball.wy = 0;
          });
        }
        if (isSettled(game.balls)) endShot();
      } else {
        updateFalling(world, dt);
        if (game.phase === 'aim' && game.isCpuTurn()) runCpu(dt);
      }
    };

    return game;
  }

  return {
    STEP,
    TABLE,
    PHYSICS,
    PULL_MAX,
    LEVELS,
    POCKETS,
    SEGMENTS,
    BLACK,
    clamp,
    groupOf,
    createRandom,
    createGame,
    simulateShot,
    powerToSpeed,
    speedToPower,
    castCue,
    isInsideKitchen
  };
});
