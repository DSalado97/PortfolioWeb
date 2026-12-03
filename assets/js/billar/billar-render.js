/**
 * Billar: dibujo en Canvas 2D.
 *
 * La mesa se coloca con un margen alrededor igual al arrastre de fuerza máxima,
 * así siempre hay sitio para tirar con toda la fuerza, y se gira a vertical si
 * la pantalla es alta. La mesa fija se dibuja una vez en un lienzo aparte.
 */
(function (root) {
  'use strict';

  // Colores de las bolas 1 a 8 (las rayadas repiten color: 9 = 1, 10 = 2...).
  const BALL_COLORS = {
    1: '#f2c12e',
    2: '#2457c5',
    3: '#d9392b',
    4: '#5d3ea0',
    5: '#f07b22',
    6: '#1a8b50',
    7: '#8c2b2b',
    8: '#181818'
  };
  const CUE_COLOR = '#f7f3e8';
  const ROOM_COLOR = '#13201a';
  const FELT = '#1f7a4d';
  const FELT_DARK = '#17643e';

  function createRenderer(canvas, options = {}) {
    const core = root.BillarCore;
    const { TABLE, POCKETS, PULL_MAX } = core;
    const W = TABLE.width;
    const H = TABLE.height;
    const R = TABLE.ballRadius;
    const MARGIN = PULL_MAX + R + 12;
    const reducedMotion = options.reducedMotion || (() => false);
    const context = canvas.getContext('2d');
    const tableLayer = document.createElement('canvas');
    const sprites = new Map();
    let shadowSprite = null;
    let width = 0;
    let height = 0;
    let ratio = 1;
    let clock = 0;

    // Vista: escala (px por mm), giro y origen en píxeles CSS.
    const view = { scale: 1, portrait: false, ox: 0, oy: 0 };

    function layout() {
      const fit = (w, h) => Math.min(width / w, height / h);
      const landscape = fit(W + 2 * MARGIN, H + 2 * MARGIN);
      const portrait = fit(H + 2 * MARGIN, W + 2 * MARGIN);
      view.portrait = portrait > landscape * 1.08;
      view.scale = view.portrait ? portrait : landscape;
      const s = view.scale;
      if (view.portrait) {
        view.ox = (width - H * s) / 2;
        view.oy = (height - W * s) / 2;
      } else {
        view.ox = (width - W * s) / 2;
        view.oy = (height - H * s) / 2;
      }
    }

    // De mesa (mm) a pantalla (px CSS) y al revés. En vertical, la cabecera queda abajo.
    function toScreen(x, y) {
      const s = view.scale;
      return view.portrait
        ? { x: view.ox + y * s, y: view.oy + (W - x) * s }
        : { x: view.ox + x * s, y: view.oy + y * s };
    }

    function toTable(px, py) {
      const s = view.scale;
      return view.portrait
        ? { x: W - (py - view.oy) / s, y: (px - view.ox) / s }
        : { x: (px - view.ox) / s, y: (py - view.oy) / s };
    }

    function setTableTransform(target) {
      const s = view.scale * ratio;
      if (view.portrait) {
        target.setTransform(0, -s, s, 0, view.ox * ratio, (view.oy + W * view.scale) * ratio);
      } else {
        target.setTransform(s, 0, 0, s, view.ox * ratio, view.oy * ratio);
      }
    }

    /* --- Mesa fija --- */

    function roundedRect(target, x, y, w, h, r) {
      target.beginPath();
      target.moveTo(x + r, y);
      target.arcTo(x + w, y, x + w, y + h, r);
      target.arcTo(x + w, y + h, x, y + h, r);
      target.arcTo(x, y + h, x, y, r);
      target.arcTo(x, y, x + w, y, r);
      target.closePath();
    }

    // Garganta de cada tronera, entre las mandíbulas.
    function pocketThroat(target, index) {
      const { cornerMouth: c, sideMouth: m, jaw: j } = TABLE;
      const shapes = [
        [[c, 0], [c - j, -j], [-j, c - j], [0, c]],
        [[W / 2 - m, 0], [W / 2 - m, -j], [W / 2 + m, -j], [W / 2 + m, 0]],
        [[W - c, 0], [W - c + j, -j], [W + j, c - j], [W, c]],
        [[c, H], [c - j, H + j], [-j, H - c + j], [0, H - c]],
        [[W / 2 - m, H], [W / 2 - m, H + j], [W / 2 + m, H + j], [W / 2 + m, H]],
        [[W - c, H], [W - c + j, H + j], [W + j, H - c + j], [W, H - c]]
      ];
      target.beginPath();
      shapes[index].forEach(([x, y], k) => (k ? target.lineTo(x, y) : target.moveTo(x, y)));
      target.closePath();
    }

    function holeCenter(pocket) {
      const push = pocket.side ? 14 : 12;
      return {
        x: pocket.x + Math.sign(pocket.x - W / 2) * (pocket.side ? 0 : push),
        y: pocket.y + Math.sign(pocket.y - H / 2) * push
      };
    }

    function drawTableLayer() {
      tableLayer.width = Math.max(1, Math.round(width * ratio));
      tableLayer.height = Math.max(1, Math.round(height * ratio));
      const g = tableLayer.getContext('2d');
      g.setTransform(ratio, 0, 0, ratio, 0, 0);

      // Sala: luz cenital sobre la mesa.
      const center = toScreen(W / 2, H / 2);
      const room = g.createRadialGradient(center.x, center.y, 0, center.x, center.y, Math.max(width, height) * 0.75);
      room.addColorStop(0, '#22352b');
      room.addColorStop(1, ROOM_COLOR);
      g.fillStyle = room;
      g.fillRect(0, 0, width, height);

      setTableTransform(g);
      const { rail, cushion } = TABLE;

      // Sombra de la mesa sobre el suelo.
      g.save();
      g.shadowColor = 'rgba(0, 0, 0, 0.5)';
      g.shadowBlur = 40 * view.scale * ratio;
      roundedRect(g, -rail, -rail, W + 2 * rail, H + 2 * rail, 46);
      g.fillStyle = '#5a3418';
      g.fill();
      g.restore();

      // Madera.
      const wood = g.createLinearGradient(0, -rail, 0, H + rail);
      wood.addColorStop(0, '#8a5629');
      wood.addColorStop(0.5, '#6e4020');
      wood.addColorStop(1, '#583116');
      roundedRect(g, -rail, -rail, W + 2 * rail, H + 2 * rail, 46);
      g.fillStyle = wood;
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(255, 220, 170, 0.18)';
      roundedRect(g, -rail + 10, -rail + 10, W + 2 * rail - 20, H + 2 * rail - 20, 38);
      g.stroke();

      // Bandas de goma forradas de paño.
      g.fillStyle = FELT_DARK;
      g.fillRect(-cushion, -cushion, W + 2 * cushion, H + 2 * cushion);

      // Paño con la luz en el centro.
      const felt = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.62);
      felt.addColorStop(0, '#25905a');
      felt.addColorStop(1, FELT);
      g.fillStyle = felt;
      g.fillRect(0, 0, W, H);

      // Sombra de las bandas sobre el paño.
      g.strokeStyle = 'rgba(0, 0, 0, 0.18)';
      g.lineWidth = 8;
      g.strokeRect(4, 4, W - 8, H - 8);

      // Troneras: garganta y agujero.
      POCKETS.forEach((pocket, index) => {
        const hole = holeCenter(pocket);
        const radius = pocket.side ? 50 : 56;
        g.fillStyle = '#2a1a0f';
        g.beginPath();
        g.arc(hole.x, hole.y, radius + 12, 0, Math.PI * 2);
        g.fill();
        pocketThroat(g, index);
        g.fillStyle = '#0f3d26';
        g.fill();
        const depth = g.createRadialGradient(hole.x, hole.y, radius * 0.2, hole.x, hole.y, radius);
        depth.addColorStop(0, '#000000');
        depth.addColorStop(1, '#141414');
        g.fillStyle = depth;
        g.beginPath();
        g.arc(hole.x, hole.y, radius, 0, Math.PI * 2);
        g.fill();
      });

      // Diamantes de las bandas.
      g.fillStyle = '#efe3c4';
      const diamond = (x, y) => {
        g.beginPath();
        g.moveTo(x, y - 9);
        g.lineTo(x + 6, y);
        g.lineTo(x, y + 9);
        g.lineTo(x - 6, y);
        g.closePath();
        g.fill();
      };
      const middle = cushion + (rail - cushion) / 2;
      for (let k = 1; k < 8; k++) {
        if (k === 4) continue;
        diamond((W * k) / 8, -middle);
        diamond((W * k) / 8, H + middle);
      }
      for (let k = 1; k < 4; k++) {
        diamond(-middle, (H * k) / 4);
        diamond(W + middle, (H * k) / 4);
      }

      // Línea de cabecera y puntos de salida.
      g.strokeStyle = 'rgba(255, 255, 255, 0.13)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(TABLE.headX, 0);
      g.lineTo(TABLE.headX, H);
      g.stroke();
      g.fillStyle = 'rgba(255, 255, 255, 0.3)';
      [TABLE.headX, TABLE.footX].forEach(x => {
        g.beginPath();
        g.arc(x, H / 2, 5, 0, Math.PI * 2);
        g.fill();
      });
    }

    /* --- Bolas --- */

    function makeSprite(id) {
      const radius = R * view.scale * ratio;
      const size = Math.ceil(radius * 2 + 4);
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = size;
      const g = sprite.getContext('2d');
      const c = size / 2;
      g.save();
      g.beginPath();
      g.arc(c, c, radius, 0, Math.PI * 2);
      g.clip();
      if (id === 0) {
        g.fillStyle = CUE_COLOR;
        g.fillRect(0, 0, size, size);
      } else if (id > 8) {
        g.fillStyle = CUE_COLOR;
        g.fillRect(0, 0, size, size);
        g.fillStyle = BALL_COLORS[id - 8];
        g.fillRect(0, c - radius * 0.56, size, radius * 1.12);
      } else {
        g.fillStyle = BALL_COLORS[id];
        g.fillRect(0, 0, size, size);
      }
      if (id !== 0 && radius > 6) {
        g.fillStyle = CUE_COLOR;
        g.beginPath();
        g.arc(c, c, radius * 0.46, 0, Math.PI * 2);
        g.fill();
        if (radius > 13) {
          g.fillStyle = '#1b1b1b';
          g.font = `700 ${Math.round(radius * (id > 9 ? 0.5 : 0.58))}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(String(id), c, c + radius * 0.04);
        }
      }
      // Volumen: sombra hacia abajo a la derecha y brillo arriba a la izquierda.
      const shade = g.createRadialGradient(c - radius * 0.35, c - radius * 0.4, radius * 0.1, c, c, radius * 1.05);
      shade.addColorStop(0, 'rgba(255, 255, 255, 0.2)');
      shade.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
      shade.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
      g.fillStyle = shade;
      g.fillRect(0, 0, size, size);
      g.restore();
      g.fillStyle = 'rgba(255, 255, 255, 0.75)';
      g.beginPath();
      g.ellipse(c - radius * 0.36, c - radius * 0.42, radius * 0.2, radius * 0.13, -0.6, 0, Math.PI * 2);
      g.fill();
      return sprite;
    }

    function makeShadow() {
      const radius = R * view.scale * ratio;
      const size = Math.ceil(radius * 3.2);
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = size;
      const g = sprite.getContext('2d');
      const shadow = g.createRadialGradient(size / 2, size / 2, radius * 0.4, size / 2, size / 2, radius * 1.4);
      shadow.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
      shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = shadow;
      g.fillRect(0, 0, size, size);
      return sprite;
    }

    function buildSprites() {
      sprites.clear();
      for (let id = 0; id <= 15; id++) sprites.set(id, makeSprite(id));
      shadowSprite = makeShadow();
    }

    /* --- Dibujo por fotograma --- */

    function drawKitchen(game) {
      context.save();
      setTableTransform(context);
      context.fillStyle = 'rgba(255, 255, 255, 0.05)';
      context.fillRect(0, 0, TABLE.headX, H);
      context.strokeStyle = 'rgba(255, 255, 255, 0.3)';
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(TABLE.headX, 0);
      context.lineTo(TABLE.headX, H);
      context.stroke();
      const cue = game.balls[0];
      if (cue.state === 'table') {
        context.setLineDash([10, 8]);
        context.lineDashOffset = reducedMotion() ? 0 : -clock * 30;
        context.strokeStyle = 'rgba(255, 255, 255, 0.7)';
        context.beginPath();
        context.arc(cue.x, cue.y, R + 14, 0, Math.PI * 2);
        context.stroke();
      }
      context.restore();
    }

    function drawBalls(game) {
      const d = ratio;
      context.setTransform(1, 0, 0, 1, 0, 0);
      const shadowOffset = R * view.scale * 0.22;
      for (const ball of game.balls) {
        if (ball.state !== 'table') continue;
        const p = toScreen(ball.x, ball.y);
        context.drawImage(shadowSprite, (p.x + shadowOffset) * d - shadowSprite.width / 2, (p.y + shadowOffset * 1.3) * d - shadowSprite.height / 2);
      }
      for (const ball of game.balls) {
        if (ball.state === 'pocketed') continue;
        const sprite = sprites.get(ball.id);
        const p = toScreen(ball.x, ball.y);
        if (ball.state === 'falling') {
          const size = sprite.width * (1 - ball.fall * 0.45);
          context.globalAlpha = Math.max(0, 1 - ball.fall * ball.fall);
          context.drawImage(sprite, p.x * d - size / 2, p.y * d - size / 2, size, size);
          context.globalAlpha = 1;
        } else {
          context.drawImage(sprite, p.x * d - sprite.width / 2, p.y * d - sprite.height / 2);
        }
      }
    }

    function drawCueStick(cue, angle, pull) {
      const px = 1 / view.scale;
      const back = angle + Math.PI;
      const dx = Math.cos(back);
      const dy = Math.sin(back);
      const tip = R + 10 + pull;
      const length = 1450;
      const nx = -dy;
      const ny = dx;
      const point = (along, side) => [cue.x + dx * along + nx * side, cue.y + dy * along + ny * side];
      const piece = (from, to, w1, w2, color) => {
        const a = point(from, w1);
        const b = point(to, w2);
        const c = point(to, -w2);
        const e = point(from, -w1);
        context.beginPath();
        context.moveTo(a[0], a[1]);
        context.lineTo(b[0], b[1]);
        context.lineTo(c[0], c[1]);
        context.lineTo(e[0], e[1]);
        context.closePath();
        context.fillStyle = color;
        context.fill();
      };
      const width = along => 6.5 + (along / length) * 8.5;
      context.save();
      context.shadowColor = 'rgba(0, 0, 0, 0.35)';
      context.shadowBlur = 8 * ratio;
      context.shadowOffsetX = 4 * ratio;
      context.shadowOffsetY = 6 * ratio;
      piece(tip, tip + length, width(0), width(length), '#e6c48a');
      context.restore();
      piece(tip, tip + 4, width(0), width(4), '#3d6fa8');
      piece(tip + 4, tip + 24, width(4), width(24), '#f4efe2');
      piece(tip + length * 0.62, tip + length, width(length * 0.62), width(length), '#3a1f12');
      piece(tip + length * 0.62, tip + length * 0.62 + 14, width(length * 0.62), width(length * 0.62 + 14), '#d9b25c');
      context.lineWidth = px;
    }

    function drawAim(game, aim) {
      const cue = game.balls[0];
      if (cue.state !== 'table') return;
      const px = 1 / view.scale;
      const prediction = game.predict(aim.angle);
      const dx = Math.cos(aim.angle);
      const dy = Math.sin(aim.angle);
      context.save();
      setTableTransform(context);
      context.lineCap = 'round';

      // Roja: hacia dónde irá la blanca, hasta el primer contacto.
      context.strokeStyle = 'rgba(255, 82, 72, 0.95)';
      context.lineWidth = 2.5 * px;
      context.beginPath();
      context.moveTo(cue.x + dx * R, cue.y + dy * R);
      context.lineTo(prediction.x, prediction.y);
      context.stroke();

      // Bola fantasma y salida de las dos bolas tras el choque.
      context.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      context.lineWidth = 2 * px;
      context.beginPath();
      context.arc(prediction.x, prediction.y, R, 0, Math.PI * 2);
      context.stroke();
      if (prediction.ball !== null && aim.guides !== false) {
        const target = game.balls[prediction.ball];
        const objectLength = 90 + 260 * prediction.targetPower;
        context.strokeStyle = 'rgba(255, 82, 72, 0.85)';
        context.beginPath();
        context.moveTo(target.x, target.y);
        context.lineTo(target.x + prediction.targetX * objectLength, target.y + prediction.targetY * objectLength);
        context.stroke();
        const deflection = Math.hypot(prediction.cueX, prediction.cueY);
        if (deflection > 0.05) {
          context.setLineDash([8 * px, 8 * px]);
          context.strokeStyle = 'rgba(255, 255, 255, 0.55)';
          context.beginPath();
          context.moveTo(prediction.x, prediction.y);
          context.lineTo(prediction.x + prediction.cueX * 200, prediction.y + prediction.cueY * 200);
          context.stroke();
          context.setLineDash([]);
        }
      }

      context.restore();
    }

    // Blanca: la fuerza, de la bola hacia el dedo o el cursor (por encima del taco).
    function drawForce(game, aim) {
      const cue = game.balls[0];
      if (cue.state !== 'table' || !(aim.pull > 0)) return;
      const px = 1 / view.scale;
      const dx = Math.cos(aim.angle);
      const dy = Math.sin(aim.angle);
      context.save();
      setTableTransform(context);
      context.lineCap = 'round';
      context.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      context.lineWidth = 3.5 * px;
      context.beginPath();
      context.moveTo(cue.x, cue.y);
      context.lineTo(cue.x - dx * aim.pull, cue.y - dy * aim.pull);
      context.stroke();
      context.fillStyle = '#ffffff';
      context.beginPath();
      context.arc(cue.x - dx * aim.pull, cue.y - dy * aim.pull, 5 * px, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }

    function drawStick(game, angle, pull) {
      context.save();
      setTableTransform(context);
      drawCueStick(game.balls[0], angle, pull);
      context.restore();
    }

    // Anillo suave que indica dónde pulsar para tirar.
    function drawCueHint(game) {
      const cue = game.balls[0];
      if (cue.state !== 'table') return;
      const pulse = reducedMotion() ? 0.5 : (Math.sin(clock * 3.2) + 1) / 2;
      context.save();
      setTableTransform(context);
      context.strokeStyle = `rgba(255, 255, 255, ${0.25 + pulse * 0.3})`;
      context.lineWidth = 2.5 / view.scale;
      context.beginPath();
      context.arc(cue.x, cue.y, R + 8 + pulse * 6, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    }

    // Bandeja bajo la mesa con las bolas de cada jugador (las metidas, apagadas).
    function drawTray(game) {
      const size = Math.min(26, Math.max(12, R * 2 * view.scale));
      const gap = size * 0.25;
      const below = toScreen(view.portrait ? -TABLE.rail : W / 2, view.portrait ? H / 2 : H + TABLE.rail);
      const space = height - below.y;
      if (space < size + 8) return;
      const y = below.y + Math.min(space / 2, size * 1.2);
      const solids = [1, 2, 3, 4, 5, 6, 7];
      const stripes = [9, 10, 11, 12, 13, 14, 15];
      let rows = [];
      if (game.mode === 'solo') {
        rows = [{ label: '', ids: solids.concat(stripes, 8) }];
      } else if (game.groups[0]) {
        rows = [0, 1].map(player => ({
          label: player === 0 ? 'Tú' : 'CPU',
          ids: (game.groups[player] === 'lisas' ? solids : stripes).concat(8)
        }));
      }
      if (!rows.length) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.font = `700 ${Math.round(size * 0.62)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      context.textBaseline = 'middle';
      const labelWidth = row => (row.label ? context.measureText(row.label).width + size * 0.4 : 0);
      const rowWidth = row => labelWidth(row) + row.ids.length * size + (row.ids.length - 1) * gap;
      const total = rows.reduce((sum, row) => sum + rowWidth(row), 0) + (rows.length - 1) * size * 1.2;
      if (total > width - 16) return;
      let x = width / 2 - total / 2;
      rows.forEach(row => {
        if (row.label) {
          context.fillStyle = 'rgba(244, 236, 216, 0.75)';
          context.fillText(row.label, x, y);
          x += labelWidth(row);
        }
        row.ids.forEach(id => {
          context.globalAlpha = game.balls[id].state === 'table' ? 1 : 0.22;
          context.drawImage(sprites.get(id), x, y - size / 2, size, size);
          x += size + gap;
        });
        context.globalAlpha = 1;
        x += size * 1.2 - gap;
      });
    }

    return {
      view,
      toTable,
      toScreen,

      resize(nextWidth, nextHeight, nextRatio) {
        width = nextWidth;
        height = nextHeight;
        ratio = nextRatio;
        canvas.width = Math.max(1, Math.round(width * ratio));
        canvas.height = Math.max(1, Math.round(height * ratio));
        layout();
        drawTableLayer();
        buildSprites();
      },

      // ui: { aim, hint, kitchen, showTray }
      draw(game, ui = {}, dt = 0) {
        if (!width || !height) return;
        clock += dt;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.drawImage(tableLayer, 0, 0);
        if (ui.kitchen) drawKitchen(game);
        drawBalls(game);
        if (ui.hint) drawCueHint(game);
        if (ui.aim) {
          drawAim(game, ui.aim);
          drawStick(game, ui.aim.angle, ui.aim.pull * 0.6);
          drawForce(game, ui.aim);
        } else if (game.cpu && game.cpu.stage === 'aim' && game.phase === 'aim') {
          const t = Math.min(1, game.cpu.time / 0.9);
          const draw = t < 0.75 ? Math.sin((t / 0.75) * Math.PI / 2) : 1 - (t - 0.75) / 0.25;
          drawAim(game, { angle: game.cpu.angle, pull: 0, guides: false });
          drawStick(game, game.cpu.angle, Math.max(0, draw) * game.cpu.power * core.PULL_MAX * 0.6);
        }
        if (ui.showTray) drawTray(game);
      }
    };
  }

  root.BillarRender = { createRenderer, BALL_COLORS };
})(typeof self !== 'undefined' ? self : this);
