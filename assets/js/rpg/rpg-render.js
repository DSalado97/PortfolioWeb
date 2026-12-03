/**
 * RPG: dibujo en canvas del mapa, los combates, los pueblos y los minijuegos.
 *
 * Solo lee el estado (la partida del núcleo y el minijuego en curso) y guarda
 * animaciones propias: cámara, paso del héroe, dados, cifras de daño y temblores.
 */
(function (root) {
  'use strict';

  const FUENTE = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const TERRENO = {
    prado: '#7da95b',
    camino: '#c9a76e',
    bosque: '#4f8a4a',
    colinas: '#a88e66',
    agua: '#3f7fb6'
  };
  const CLASE_COLOR = {
    guerrero: '#c8473a',
    picaro: '#2f9e5b',
    barbaro: '#d0702a',
    diplomatico: '#3a86c8',
    sacerdote: '#e0b83a',
    pacifista: '#9a5bc0'
  };
  const SIMBOLOS = ['◆', '▲', '●', '■', '★', '✚'];

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const lerp = (a, b, t) => a + (b - a) * t;

  // Azar fijo por casilla para los detalles del terreno (siempre igual en el mismo sitio).
  function hash(x, y, n) {
    let h = Math.imul(x * 374761393 + y * 668265263 + n * 2147483647, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Oscuridad del cielo según la hora (0 de día, 1 en plena noche).
  function oscuridad(hora) {
    if (hora >= 21 || hora < 5) return 1;
    if (hora >= 18) return (hora - 18) / 3;
    if (hora < 8) return (8 - hora) / 3;
    return 0;
  }

  function createRenderer(canvas, { reducedMotion = () => false } = {}) {
    const core = root.RpgCore;
    const ctx = canvas.getContext('2d');
    const view = { width: 0, height: 0, ratio: 1, tile: 40 };
    const camara = { x: 0, y: 0, lista: false };
    const heroe = { x: 0, y: 0, paso: 0 };
    let capa = null;
    let capaTile = 0;
    let tiempo = 0;
    let efectos = [];
    let dados = null;
    let temblor = { quien: null, edad: 9 };

    /* --- Preparación --- */

    function resize(width, height, ratio) {
      view.width = width;
      view.height = height;
      view.ratio = ratio;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      view.tile = Math.round(clamp(Math.min(width / 12.5, height / 8.5), 24, 64));
    }

    function pintarCasilla(c, terreno, x, y, px, py, t) {
      c.fillStyle = TERRENO[terreno];
      c.fillRect(px, py, t + 1, t + 1);
      const r = n => hash(x, y, n);
      if (terreno === 'prado') {
        c.strokeStyle = 'rgba(40, 80, 30, 0.35)';
        c.lineWidth = Math.max(1, t / 28);
        for (let i = 0; i < 3; i++) {
          const gx = px + t * (0.15 + 0.7 * r(i));
          const gy = py + t * (0.2 + 0.7 * r(i + 7));
          c.beginPath();
          c.moveTo(gx - t * 0.05, gy);
          c.lineTo(gx, gy - t * 0.1);
          c.lineTo(gx + t * 0.05, gy);
          c.stroke();
        }
      } else if (terreno === 'camino') {
        c.fillStyle = 'rgba(120, 90, 50, 0.25)';
        for (let i = 0; i < 4; i++) c.fillRect(px + t * r(i), py + t * r(i + 4), t * 0.06, t * 0.06);
      } else if (terreno === 'bosque') {
        c.fillStyle = 'rgba(25, 60, 30, 0.35)';
        c.fillRect(px, py, t + 1, t + 1);
        for (let i = 0; i < 3; i++) {
          const tx = px + t * (0.2 + 0.6 * r(i));
          const ty = py + t * (0.35 + 0.5 * r(i + 3));
          const s = t * (0.18 + 0.08 * r(i + 9));
          c.fillStyle = '#5a3d22';
          c.fillRect(tx - s * 0.12, ty, s * 0.24, s * 0.5);
          c.fillStyle = i % 2 ? '#2f6b36' : '#3b7d3e';
          c.beginPath();
          c.moveTo(tx, ty - s * 1.4);
          c.lineTo(tx + s * 0.75, ty + s * 0.1);
          c.lineTo(tx - s * 0.75, ty + s * 0.1);
          c.closePath();
          c.fill();
        }
      } else if (terreno === 'colinas') {
        for (let i = 0; i < 2; i++) {
          const hx = px + t * (0.3 + 0.4 * r(i));
          const hy = py + t * (0.55 + 0.25 * r(i + 2));
          const s = t * (0.22 + 0.1 * r(i + 5));
          c.fillStyle = '#8f7652';
          c.beginPath();
          c.ellipse(hx, hy, s * 1.2, s * 0.75, 0, Math.PI, 0);
          c.fill();
          c.fillStyle = 'rgba(255, 245, 220, 0.25)';
          c.beginPath();
          c.ellipse(hx - s * 0.3, hy - s * 0.35, s * 0.35, s * 0.18, -0.4, 0, Math.PI * 2);
          c.fill();
        }
      } else if (terreno === 'agua') {
        c.strokeStyle = 'rgba(220, 240, 255, 0.35)';
        c.lineWidth = Math.max(1, t / 24);
        for (let i = 0; i < 2; i++) {
          const wy = py + t * (0.3 + 0.4 * r(i));
          const wx = px + t * (0.15 + 0.4 * r(i + 3));
          c.beginPath();
          c.moveTo(wx, wy);
          c.quadraticCurveTo(wx + t * 0.12, wy - t * 0.08, wx + t * 0.24, wy);
          c.quadraticCurveTo(wx + t * 0.36, wy + t * 0.08, wx + t * 0.48, wy);
          c.stroke();
        }
      }
    }

    // El terreno se dibuja una vez por tamaño de casilla en una capa aparte.
    function prepararCapa() {
      const t = view.tile;
      if (capa && capaTile === t) return;
      const lado = core.LADO;
      capa = document.createElement('canvas');
      capa.width = lado * t;
      capa.height = lado * t;
      const c = capa.getContext('2d');
      for (let y = core.RADIO; y >= -core.RADIO; y--) {
        for (let x = -core.RADIO; x <= core.RADIO; x++) {
          pintarCasilla(c, core.terrenoEn(x, y), x, y, (x + core.RADIO) * t, (core.RADIO - y) * t, t);
        }
      }
      capaTile = t;
    }

    /* --- Mapa --- */

    const aPantalla = (x, y) => ({
      x: view.width / 2 + (x - camara.x) * view.tile,
      y: view.height / 2 - (y - camara.y) * view.tile
    });

    function celdaEn(px, py) {
      const x = Math.round((px - view.width / 2) / view.tile + camara.x);
      const y = Math.round(camara.y - (py - view.height / 2) / view.tile);
      return core.terrenoEn(x, y) ? { x, y } : null;
    }

    function icono(c, tipo, cx, cy, t, apagado) {
      const s = t * 0.34;
      c.save();
      c.globalAlpha *= apagado ? 0.55 : 1;
      c.lineWidth = Math.max(1.5, t / 22);
      c.strokeStyle = 'rgba(20, 14, 8, 0.85)';
      if (tipo === 'pueblo') {
        c.fillStyle = apagado ? '#9c9284' : '#e9d3a6';
        c.beginPath();
        c.rect(cx - s * 0.8, cy - s * 0.2, s * 1.6, s * 1.05);
        c.fill();
        c.stroke();
        c.fillStyle = apagado ? '#6f645a' : '#b5482f';
        c.beginPath();
        c.moveTo(cx - s, cy - s * 0.15);
        c.lineTo(cx, cy - s * 1.05);
        c.lineTo(cx + s, cy - s * 0.15);
        c.closePath();
        c.fill();
        c.stroke();
        c.fillStyle = '#4a3220';
        c.fillRect(cx - s * 0.18, cy + s * 0.35, s * 0.36, s * 0.5);
      } else if (tipo === 'jefe') {
        c.fillStyle = apagado ? '#8a8a8a' : '#b8352b';
        c.beginPath();
        c.moveTo(cx, cy - s * 1.1);
        c.lineTo(cx + s, cy);
        c.lineTo(cx, cy + s * 1.1);
        c.lineTo(cx - s, cy);
        c.closePath();
        c.fill();
        c.stroke();
        c.fillStyle = '#f3ead7';
        c.beginPath();
        c.arc(cx, cy - s * 0.1, s * 0.45, 0, Math.PI * 2);
        c.fill();
        c.fillRect(cx - s * 0.25, cy + s * 0.2, s * 0.5, s * 0.25);
        c.fillStyle = '#2a1a12';
        c.beginPath();
        c.arc(cx - s * 0.17, cy - s * 0.12, s * 0.1, 0, Math.PI * 2);
        c.arc(cx + s * 0.17, cy - s * 0.12, s * 0.1, 0, Math.PI * 2);
        c.fill();
      } else {
        c.fillStyle = apagado ? '#8a8a8a' : '#f2c14e';
        c.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + i * Math.PI / 5;
          const rr = i % 2 ? s * 0.45 : s;
          c.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        }
        c.closePath();
        c.fill();
        c.stroke();
      }
      c.restore();
    }

    function dibujarHeroe(c, cx, cy, t, clase, rebote) {
      const r = t * 0.28;
      c.save();
      c.fillStyle = 'rgba(0, 0, 0, 0.3)';
      c.beginPath();
      c.ellipse(cx, cy + r * 0.95, r * 0.9, r * 0.32, 0, 0, Math.PI * 2);
      c.fill();
      const y = cy - rebote;
      c.fillStyle = CLASE_COLOR[clase] || '#c8473a';
      c.strokeStyle = '#f7efdc';
      c.lineWidth = Math.max(2, t / 16);
      c.beginPath();
      c.arc(cx, y, r, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.fillStyle = '#f7efdc';
      c.beginPath();
      c.arc(cx, y - r * 0.15, r * 0.32, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    function dibujarMapa(estado, dt) {
      const partida = estado.partida;
      const t = view.tile;
      prepararCapa();
      // El héroe se desliza hasta su casilla; la cámara le sigue.
      if (!camara.lista || estado.saltar) {
        heroe.x = partida.x;
        heroe.y = partida.y;
        camara.x = partida.x;
        camara.y = partida.y;
        camara.lista = true;
      }
      const suave = reducedMotion() ? 1 : 1 - Math.pow(0.0001, dt);
      const antes = Math.abs(heroe.x - partida.x) + Math.abs(heroe.y - partida.y);
      heroe.x = lerp(heroe.x, partida.x, Math.min(1, suave * 1.6));
      heroe.y = lerp(heroe.y, partida.y, Math.min(1, suave * 1.6));
      if (antes > 0.02) heroe.paso += dt * 14;
      camara.x = lerp(camara.x, heroe.x, suave);
      camara.y = lerp(camara.y, heroe.y, suave);

      ctx.fillStyle = '#141820';
      ctx.fillRect(0, 0, view.width, view.height);
      const origen = aPantalla(-core.RADIO, core.RADIO);
      ctx.drawImage(capa, Math.round(origen.x - t / 2), Math.round(origen.y - t / 2));

      // Rango de casillas visibles.
      const mx = Math.ceil(view.width / t / 2) + 1;
      const my = Math.ceil(view.height / t / 2) + 1;
      const x0 = Math.max(-core.RADIO, Math.floor(camara.x - mx));
      const x1 = Math.min(core.RADIO, Math.ceil(camara.x + mx));
      const y0 = Math.max(-core.RADIO, Math.floor(camara.y - my));
      const y1 = Math.min(core.RADIO, Math.ceil(camara.y + my));

      // Lugares vistos.
      const datos = core.datos;
      datos.LUGARES.forEach(lugar => {
        const p = aPantalla(lugar.x, lugar.y);
        if (p.x < -t || p.x > view.width + t || p.y < -t || p.y > view.height + t) return;
        const conocido = partida.conocidos.includes(lugar.id);
        if (!conocido) return;
        const hecho = lugar.tipo !== 'pueblo' && core.completado(partida, lugar.id);
        icono(ctx, lugar.tipo, p.x, p.y, t, hecho);
      });

      // Niebla: lo que aún no has visto queda oscuro (los lugares que te han contado asoman).
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (core.visto(partida, x, y)) continue;
          const p = aPantalla(x, y);
          ctx.fillStyle = 'rgba(16, 19, 28, 0.93)';
          ctx.fillRect(Math.floor(p.x - t / 2), Math.floor(p.y - t / 2), t + 1, t + 1);
          const lugar = core.lugarEn(x, y);
          if (lugar && partida.conocidos.includes(lugar.id)) {
            ctx.save();
            ctx.globalAlpha = 0.85;
            icono(ctx, lugar.tipo, p.x, p.y, t, lugar.tipo !== 'pueblo' && core.completado(partida, lugar.id));
            ctx.restore();
          }
        }
      }

      // Borde del mundo.
      const a = aPantalla(-core.RADIO, core.RADIO);
      ctx.strokeStyle = 'rgba(243, 234, 215, 0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(a.x - t / 2, a.y - t / 2, core.LADO * t, core.LADO * t);

      // Nombres de los lugares conocidos.
      if (t >= 34) {
        ctx.font = `600 ${Math.round(t * 0.24)}px ${FUENTE}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        datos.LUGARES.forEach(lugar => {
          if (!partida.conocidos.includes(lugar.id)) return;
          const p = aPantalla(lugar.x, lugar.y);
          const nombre = lugar.tipo === 'pueblo' ? lugar.nombre : (lugar.tipo === 'jefe' ? 'Jefe' : 'Evento');
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(15, 12, 8, 0.8)';
          ctx.strokeText(nombre, p.x, p.y + t * 0.42);
          ctx.fillStyle = '#f7efdc';
          ctx.fillText(nombre, p.x, p.y + t * 0.42);
        });
      }

      // Ruta prevista al pulsar una casilla lejana.
      if (estado.ruta && estado.ruta.length) {
        ctx.fillStyle = 'rgba(247, 239, 220, 0.75)';
        estado.ruta.forEach(([x, y]) => {
          const p = aPantalla(x, y);
          ctx.beginPath();
          ctx.arc(p.x, p.y, t * 0.07, 0, Math.PI * 2);
          ctx.fill();
        });
      }
      if (estado.hover) {
        const p = aPantalla(estado.hover.x, estado.hover.y);
        ctx.strokeStyle = 'rgba(247, 239, 220, 0.8)';
        ctx.lineWidth = 2;
        roundRect(ctx, p.x - t / 2 + 2, p.y - t / 2 + 2, t - 4, t - 4, t * 0.12);
        ctx.stroke();
      }

      const ph = aPantalla(heroe.x, heroe.y);
      const rebote = reducedMotion() ? 0 : Math.abs(Math.sin(heroe.paso)) * t * 0.08;
      dibujarHeroe(ctx, ph.x, ph.y, t, partida.clase, rebote);

      // Noche: el mundo se oscurece, salvo un halo alrededor del héroe.
      const sombra = oscuridad(core.hora(partida)) * 0.62;
      if (sombra > 0.01) {
        const gradiente = ctx.createRadialGradient(ph.x, ph.y, t * 0.8, ph.x, ph.y, t * 3.2);
        gradiente.addColorStop(0, `rgba(10, 16, 42, ${sombra * 0.25})`);
        gradiente.addColorStop(1, `rgba(10, 16, 42, ${sombra})`);
        ctx.fillStyle = gradiente;
        ctx.fillRect(0, 0, view.width, view.height);
      }

      // Coordenadas, como en el original.
      ctx.font = `600 13px ${FUENTE}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      const texto = `X ${partida.x}  ·  Y ${partida.y}`;
      const ancho = ctx.measureText(texto).width + 16;
      ctx.fillStyle = 'rgba(14, 11, 8, 0.7)';
      roundRect(ctx, 10, view.height - 34, ancho, 24, 8);
      ctx.fill();
      ctx.fillStyle = '#f3ead7';
      ctx.fillText(texto, 18, view.height - 16);

      if (estado.hud) dibujarHudDemo(partida);
    }

    // Marcador simple dentro del lienzo (para la demostración y el vídeo de la tarjeta).
    function dibujarHudDemo(partida) {
      const vidaMax = core.vidaMaxima(partida);
      const w = Math.min(150, view.width * 0.44);
      ctx.fillStyle = 'rgba(14, 11, 8, 0.72)';
      roundRect(ctx, 8, 8, w, 46, 8);
      ctx.fill();
      ctx.font = `700 11px ${FUENTE}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#f3ead7';
      ctx.fillText(`Nivel ${core.nivel(partida)}`, 15, 13);
      ctx.textAlign = 'right';
      ctx.fillText(`Oro ${partida.oro}  Carne ${partida.carne}`, 8 + w - 7, 13);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.fillRect(15, 34, w - 14, 8);
      ctx.fillStyle = '#d9534f';
      ctx.fillRect(15, 34, (w - 14) * clamp(partida.vida / vidaMax, 0, 1), 8);
    }

    /* --- Figuras de combate --- */

    function figuraHumana(c, x, y, s, color, extra) {
      c.save();
      c.translate(x, y);
      c.fillStyle = 'rgba(0, 0, 0, 0.3)';
      c.beginPath();
      c.ellipse(0, 0, 34 * s, 8 * s, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#3a2c20';
      c.fillRect(-14 * s, -38 * s, 10 * s, 38 * s);
      c.fillRect(4 * s, -38 * s, 10 * s, 38 * s);
      c.fillStyle = color;
      roundRect(c, -20 * s, -88 * s, 40 * s, 54 * s, 10 * s);
      c.fill();
      c.fillStyle = '#e6c49a';
      c.beginPath();
      c.arc(0, -104 * s, 16 * s, 0, Math.PI * 2);
      c.fill();
      if (extra) extra(c, s);
      c.restore();
    }

    function espada(c, s, lado) {
      c.save();
      c.translate(lado * 26 * s, -60 * s);
      c.rotate(lado * -0.5);
      c.fillStyle = '#d8dde3';
      c.fillRect(-3 * s, -46 * s, 6 * s, 46 * s);
      c.fillStyle = '#7a5a2a';
      c.fillRect(-10 * s, 0, 20 * s, 5 * s);
      c.fillRect(-3 * s, 5 * s, 6 * s, 12 * s);
      c.restore();
    }

    function dibujarEnemigo(c, id, x, y, s) {
      c.save();
      c.translate(x, y);
      c.fillStyle = 'rgba(0, 0, 0, 0.3)';
      c.beginPath();
      c.ellipse(0, 0, 50 * s, 10 * s, 0, 0, Math.PI * 2);
      c.fill();
      if (id === 'conejo') {
        c.fillStyle = '#d9cbb3';
        c.beginPath();
        c.ellipse(0, -18 * s, 26 * s, 18 * s, 0, 0, Math.PI * 2);
        c.ellipse(-20 * s, -34 * s, 13 * s, 12 * s, 0, 0, Math.PI * 2);
        c.fill();
        c.beginPath();
        c.ellipse(-24 * s, -58 * s, 4 * s, 16 * s, -0.2, 0, Math.PI * 2);
        c.ellipse(-15 * s, -58 * s, 4 * s, 16 * s, 0.15, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#2a1a12';
        c.beginPath();
        c.arc(-25 * s, -36 * s, 2.5 * s, 0, Math.PI * 2);
        c.fill();
      } else if (id === 'lobo') {
        c.fillStyle = '#6d6a6a';
        c.beginPath();
        c.ellipse(0, -36 * s, 44 * s, 20 * s, 0, 0, Math.PI * 2);
        c.fill();
        c.fillRect(-36 * s, -36 * s, 9 * s, 36 * s);
        c.fillRect(26 * s, -36 * s, 9 * s, 36 * s);
        c.beginPath();
        c.moveTo(-36 * s, -60 * s);
        c.lineTo(-74 * s, -46 * s);
        c.lineTo(-38 * s, -34 * s);
        c.closePath();
        c.fill();
        c.beginPath();
        c.moveTo(-40 * s, -58 * s);
        c.lineTo(-36 * s, -76 * s);
        c.lineTo(-28 * s, -58 * s);
        c.fill();
        c.beginPath();
        c.moveTo(40 * s, -44 * s);
        c.lineTo(66 * s, -58 * s);
        c.lineTo(44 * s, -34 * s);
        c.fill();
        c.fillStyle = '#f0d050';
        c.beginPath();
        c.arc(-48 * s, -52 * s, 3 * s, 0, Math.PI * 2);
        c.fill();
      } else if (id === 'oso') {
        c.fillStyle = '#5b3b22';
        c.beginPath();
        c.ellipse(0, -46 * s, 54 * s, 40 * s, 0, 0, Math.PI * 2);
        c.fill();
        c.beginPath();
        c.arc(-42 * s, -84 * s, 24 * s, 0, Math.PI * 2);
        c.fill();
        c.beginPath();
        c.arc(-56 * s, -104 * s, 8 * s, 0, Math.PI * 2);
        c.arc(-30 * s, -106 * s, 8 * s, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#8b6a4a';
        c.beginPath();
        c.ellipse(-56 * s, -78 * s, 10 * s, 8 * s, 0, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#1a100a';
        c.beginPath();
        c.arc(-46 * s, -90 * s, 3 * s, 0, Math.PI * 2);
        c.fill();
      } else if (id === 'tejedora') {
        c.strokeStyle = '#2b2233';
        c.lineWidth = 6 * s;
        for (let i = 0; i < 4; i++) {
          [-1, 1].forEach(lado => {
            c.beginPath();
            c.moveTo(0, -50 * s);
            c.lineTo(lado * (40 + i * 12) * s, (-90 + i * 10) * s);
            c.lineTo(lado * (56 + i * 16) * s, 0);
            c.stroke();
          });
        }
        c.fillStyle = '#3c2f4a';
        c.beginPath();
        c.ellipse(16 * s, -56 * s, 36 * s, 30 * s, 0, 0, Math.PI * 2);
        c.fill();
        c.beginPath();
        c.arc(-26 * s, -56 * s, 20 * s, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#e0453a';
        [[-34, -62], [-24, -66], [-30, -52], [-20, -56]].forEach(([ox, oy]) => {
          c.beginPath();
          c.arc(ox * s, oy * s, 3.5 * s, 0, Math.PI * 2);
          c.fill();
        });
      } else if (id === 'dragon') {
        c.fillStyle = '#4a4440';
        c.beginPath();
        c.moveTo(10 * s, -80 * s);
        c.lineTo(80 * s, -170 * s);
        c.lineTo(60 * s, -90 * s);
        c.lineTo(110 * s, -120 * s);
        c.lineTo(50 * s, -50 * s);
        c.closePath();
        c.fill();
        c.fillStyle = '#5e5650';
        c.beginPath();
        c.ellipse(20 * s, -50 * s, 66 * s, 38 * s, 0, 0, Math.PI * 2);
        c.fill();
        c.beginPath();
        c.moveTo(-30 * s, -70 * s);
        c.quadraticCurveTo(-60 * s, -140 * s, -80 * s, -120 * s);
        c.lineTo(-110 * s, -112 * s);
        c.lineTo(-84 * s, -100 * s);
        c.quadraticCurveTo(-60 * s, -90 * s, -20 * s, -40 * s);
        c.fill();
        c.fillStyle = '#ff7a2a';
        c.beginPath();
        c.arc(-86 * s, -118 * s, 4 * s, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = 'rgba(255, 120, 40, 0.35)';
        c.beginPath();
        c.arc(20 * s, -50 * s, 20 * s, 0, Math.PI * 2);
        c.fill();
      } else {
        // Bandido y Rey Bandido: humanos con capucha o corona.
        const rey = id === 'rey';
        figuraHumana(c, 0, 0, s, rey ? '#7a2f2f' : '#4d4a3a', (cc, ss) => {
          cc.fillStyle = rey ? '#e0b83a' : '#2f2c24';
          if (rey) {
            cc.beginPath();
            cc.moveTo(-16 * ss, -118 * ss);
            cc.lineTo(-16 * ss, -132 * ss);
            cc.lineTo(-8 * ss, -124 * ss);
            cc.lineTo(0, -136 * ss);
            cc.lineTo(8 * ss, -124 * ss);
            cc.lineTo(16 * ss, -132 * ss);
            cc.lineTo(16 * ss, -118 * ss);
            cc.closePath();
            cc.fill();
          } else {
            cc.beginPath();
            cc.arc(0, -108 * ss, 19 * ss, Math.PI, 0);
            cc.fill();
            cc.fillRect(-10 * ss, -104 * ss, 20 * ss, 6 * ss);
          }
          espada(cc, ss, -1);
        });
      }
      c.restore();
    }

    function barraVida(x, y, w, valor, max, color, nombre) {
      ctx.font = `700 13px ${FUENTE}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#f7efdc';
      ctx.fillText(nombre, x, y - 4);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      roundRect(ctx, x - w / 2, y, w, 12, 6);
      ctx.fill();
      ctx.fillStyle = color;
      roundRect(ctx, x - w / 2, y, Math.max(6, w * clamp(valor / max, 0, 1)), 12, 6);
      ctx.fill();
      ctx.font = `600 11px ${FUENTE}`;
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#f7efdc';
      ctx.fillText(`${valor}/${max}`, x, y + 15);
    }

    function dibujarDado(x, y, size, valor) {
      ctx.fillStyle = '#f7efdc';
      ctx.strokeStyle = '#2a1d10';
      ctx.lineWidth = 2;
      roundRect(ctx, x - size / 2, y - size / 2, size, size, size * 0.18);
      ctx.fill();
      ctx.stroke();
      const puntos = {
        1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]],
        4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
        6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]
      }[valor] || [];
      ctx.fillStyle = '#2a1d10';
      puntos.forEach(([px, py]) => {
        ctx.beginPath();
        ctx.arc(x + px * size * 0.25, y + py * size * 0.25, size * 0.08, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    function fondoExterior(partida, horizonte) {
      const sombra = oscuridad(core.hora(partida));
      const cielo = ctx.createLinearGradient(0, 0, 0, horizonte);
      cielo.addColorStop(0, sombra > 0.5 ? '#0f1630' : '#7fb2d8');
      cielo.addColorStop(1, sombra > 0.5 ? '#2a2f4a' : '#e9d9b0');
      ctx.fillStyle = cielo;
      ctx.fillRect(0, 0, view.width, horizonte);
      const terreno = core.terrenoEn(partida.x, partida.y) || 'prado';
      ctx.fillStyle = TERRENO[terreno === 'agua' ? 'prado' : terreno];
      ctx.fillRect(0, horizonte, view.width, view.height - horizonte);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
      ctx.fillRect(0, horizonte, view.width, 6);
      if (sombra > 0.5) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        for (let i = 0; i < 24; i++) ctx.fillRect(hash(i, 1, 3) * view.width, hash(i, 2, 3) * horizonte * 0.8, 2, 2);
      }
      return sombra;
    }

    function dibujarCombate(estado) {
      const partida = estado.partida;
      const escena = partida.escena;
      const w = view.width;
      const h = view.height;
      const horizonte = h * 0.58;
      const sombra = fondoExterior(partida, horizonte);
      const s = clamp(Math.min(w / 640, h / 380), 0.45, 1.3);
      const suelo = h * 0.8;
      const vibra = quien => (temblor.quien === quien && temblor.edad < 0.3 && !reducedMotion() ? Math.sin(temblor.edad * 80) * 6 * (1 - temblor.edad / 0.3) : 0);
      const xHeroe = w * 0.27;
      const xEnemigo = w * 0.7;
      figuraHumana(ctx, xHeroe + vibra('jugador'), suelo, s, CLASE_COLOR[partida.clase], (c, ss) => espada(c, ss, 1));
      if (escena && escena.tipo === 'combate') {
        dibujarEnemigo(ctx, escena.enemigo.id, xEnemigo + vibra('enemigo'), suelo, s * (escena.enemigo.jefe ? 1.05 : 1));
        barraVida(xEnemigo, Math.max(28, suelo - 190 * s), Math.min(170, w * 0.3), escena.enemigo.vida, escena.enemigo.vidaMax, '#d9534f', escena.enemigo.nombre);
      }
      barraVida(xHeroe, Math.max(28, suelo - 160 * s), Math.min(170, w * 0.3), partida.vida, core.vidaMaxima(partida), '#4caf50', partida.nombre);
      if (sombra > 0.5) {
        ctx.fillStyle = 'rgba(10, 16, 42, 0.25)';
        ctx.fillRect(0, 0, w, h);
      }
      if (dados) {
        const edad = dados.edad;
        const rodando = edad < 0.45 && !reducedMotion();
        const size = clamp(34 * s, 26, 42);
        const cy = h * 0.2;
        const a = rodando ? 1 + Math.floor(hash(Math.floor(edad * 30), 1, 9) * 6) : dados.a;
        const b = rodando ? 1 + Math.floor(hash(Math.floor(edad * 30), 2, 9) * 6) : dados.b;
        ctx.save();
        ctx.globalAlpha = clamp(2.2 - edad, 0, 1);
        dibujarDado(w / 2 - size * 0.7, cy, size, a);
        if (b) dibujarDado(w / 2 + size * 0.7, cy, size, b);
        ctx.restore();
      }
    }

    /* --- Pueblos y eventos --- */

    function dibujarPueblo(estado) {
      const partida = estado.partida;
      const w = view.width;
      const h = view.height;
      const horizonte = h * 0.62;
      const sombra = fondoExterior(partida, horizonte);
      const s = clamp(w / 700, 0.5, 1.4);
      const semilla = (partida.escena && partida.escena.id || 'castanal').length;
      for (let i = 0; i < 6; i++) {
        const cx = w * (0.1 + i * 0.16) + hash(i, semilla, 1) * 20;
        const ancho = (70 + hash(i, semilla, 2) * 40) * s;
        const alto = (60 + hash(i, semilla, 3) * 50) * s;
        const base = horizonte + 20 * s;
        ctx.fillStyle = ['#d8c3a0', '#c9ad86', '#e2cfaa'][i % 3];
        ctx.fillRect(cx - ancho / 2, base - alto, ancho, alto);
        ctx.fillStyle = ['#a8432f', '#7d4a2f', '#8f3a2a'][i % 3];
        ctx.beginPath();
        ctx.moveTo(cx - ancho / 2 - 8 * s, base - alto);
        ctx.lineTo(cx, base - alto - 40 * s);
        ctx.lineTo(cx + ancho / 2 + 8 * s, base - alto);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = sombra > 0.4 ? '#ffd27a' : '#4a3a2a';
        ctx.fillRect(cx - ancho * 0.25, base - alto * 0.6, 12 * s, 12 * s);
        ctx.fillRect(cx + ancho * 0.12, base - alto * 0.6, 12 * s, 12 * s);
        ctx.fillStyle = '#4a3220';
        ctx.fillRect(cx - 8 * s, base - 26 * s, 16 * s, 26 * s);
      }
      if (sombra > 0.5) {
        ctx.fillStyle = 'rgba(10, 16, 42, 0.3)';
        ctx.fillRect(0, 0, w, h);
      }
      const lugar = core.datos.LUGARES.find(item => partida.escena && item.id === partida.escena.id);
      if (lugar) titulo(lugar.nombre);
    }

    function titulo(texto) {
      ctx.font = `700 ${Math.round(clamp(view.width / 18, 20, 38))}px ${FUENTE}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(15, 12, 8, 0.75)';
      // Por debajo del HUD, que ocupa la esquina superior.
      const y = Math.max(view.height * 0.08, 92);
      ctx.strokeText(texto, view.width / 2, y);
      ctx.fillStyle = '#f7efdc';
      ctx.fillText(texto, view.width / 2, y);
    }

    /* --- Minijuegos --- */

    function fondoMinijuego(color1, color2) {
      const g = ctx.createLinearGradient(0, 0, 0, view.height);
      g.addColorStop(0, color1);
      g.addColorStop(1, color2);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, view.width, view.height);
    }

    function barraTiempo(fraccion) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fillRect(0, 0, view.width, 6);
      ctx.fillStyle = '#e0a84f';
      ctx.fillRect(0, 0, view.width * clamp(fraccion, 0, 1), 6);
    }

    function textoCentro(texto, y, tam, color = '#f7efdc') {
      ctx.font = `700 ${tam}px ${FUENTE}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(texto, view.width / 2, y);
    }

    function dibujarLenador(mj) {
      const w = view.width;
      const h = view.height;
      fondoMinijuego('#24442a', '#3d6b3a');
      const s = clamp(Math.min(w / 600, h / 400), 0.5, 1.4);
      const cx = w / 2;
      const base = h * 0.6;
      ctx.fillStyle = '#6b4a2b';
      ctx.fillRect(cx - 60 * s, base, 120 * s, 40 * s);
      ctx.fillStyle = '#8a643c';
      ctx.beginPath();
      ctx.ellipse(cx, base, 60 * s, 14 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      const partido = mj.espera > 0 && mj.ultimo > 0;
      const apertura = partido ? (1 - mj.espera / 0.6) * 40 * s * mj.ultimo : 0;
      ctx.fillStyle = '#a07a4c';
      [-1, 1].forEach(lado => {
        ctx.save();
        ctx.translate(cx + lado * apertura, base - 50 * s);
        ctx.rotate(lado * apertura * 0.006);
        ctx.fillRect(lado < 0 ? -34 * s : 0, -40 * s, 34 * s, 90 * s);
        ctx.restore();
      });
      ctx.fillStyle = '#d8b884';
      ctx.beginPath();
      ctx.ellipse(cx, base - 90 * s, 34 * s, 9 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      // Barra de fuerza con la zona buena y la aguja.
      const bx = w * 0.12;
      const bw = w * 0.76;
      const by = h * 0.82;
      const bh = clamp(22 * s, 16, 30);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      roundRect(ctx, bx, by, bw, bh, bh / 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(242, 193, 78, 0.45)';
      ctx.fillRect(bx + bw * (mj.centro - mj.ancho), by, bw * mj.ancho * 2, bh);
      ctx.fillStyle = '#5cc463';
      ctx.fillRect(bx + bw * (mj.centro - mj.ancho / 2), by, bw * mj.ancho, bh);
      ctx.fillStyle = '#f7efdc';
      ctx.fillRect(bx + bw * mj.aguja - 2, by - 8, 4, bh + 16);
      textoCentro(`Tronco ${Math.min(mj.tronco + 1, mj.troncos)} de ${mj.troncos}`, h * 0.12, 18);
      if (mj.espera > 0) {
        const notas = mj.ultimo >= 0.85 ? '¡Perfecto!' : mj.ultimo >= 0.6 ? '¡Bien!' : mj.ultimo > 0 ? 'Flojo' : 'Fallo';
        textoCentro(notas, h * 0.24, 26, mj.ultimo > 0 ? '#f2c14e' : '#ff8a7a');
      }
    }

    function dibujarDianas(mj) {
      fondoMinijuego('#3b2a1c', '#5a4028');
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
      ctx.lineWidth = 2;
      for (let y = 20; y < view.height; y += 34) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(view.width, y);
        ctx.stroke();
      }
      barraTiempo(1 - mj.t / mj.duracion);
    }

    function dibujarCarrera(mj) {
      const w = view.width;
      const h = view.height;
      fondoMinijuego('#89b6d6', '#d8c8a0');
      ctx.fillStyle = '#b87a4a';
      ctx.fillRect(0, h * 0.58, w, h * 0.18);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      for (let x = -((mj.t * 120) % 60); x < w; x += 60) ctx.fillRect(x, h * 0.665, 30, 4);
      const marca = w * 0.24;
      const velocidad = w * 0.32;
      const y = h * 0.4;
      ctx.strokeStyle = '#f7efdc';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(marca, y - 30);
      ctx.lineTo(marca, y + 30);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(247, 239, 220, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      for (let i = mj.siguiente; i < mj.pulsos; i++) {
        const x = marca + (mj.tiempos[i] - mj.t) * velocidad;
        if (x > w + 20) break;
        ctx.fillStyle = i === mj.siguiente ? '#f2c14e' : '#e07a3a';
        ctx.beginPath();
        ctx.arc(x, y, 12, 0, Math.PI * 2);
        ctx.fill();
      }
      const ultima = mj.marcas[mj.marcas.length - 1];
      if (ultima && mj.t - ultima.t < 0.3) {
        ctx.strokeStyle = ultima.tipo === 'acierto' ? '#5cc463' : '#ff6b5b';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(marca, y, 20 + (mj.t - ultima.t) * 60, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Corredor.
      const zancada = reducedMotion() ? 0 : Math.sin(mj.t * 10);
      const rx = marca - 70;
      const ry = h * 0.6;
      ctx.strokeStyle = '#2a1d10';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rx, ry - 40);
      ctx.lineTo(rx + zancada * 14, ry);
      ctx.moveTo(rx, ry - 40);
      ctx.lineTo(rx - zancada * 14, ry);
      ctx.moveTo(rx, ry - 40);
      ctx.lineTo(rx, ry - 74);
      ctx.moveTo(rx, ry - 66);
      ctx.lineTo(rx - zancada * 16, ry - 48);
      ctx.moveTo(rx, ry - 66);
      ctx.lineTo(rx + zancada * 16, ry - 48);
      ctx.stroke();
      ctx.fillStyle = '#2a1d10';
      ctx.beginPath();
      ctx.arc(rx, ry - 86, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineCap = 'butt';
      // Aliento.
      for (let i = 0; i < mj.alientoMax; i++) {
        ctx.fillStyle = i < mj.aliento ? '#4fb3d9' : 'rgba(0, 0, 0, 0.25)';
        ctx.beginPath();
        ctx.arc(24 + i * 24, h * 0.88, 8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.font = `600 13px ${FUENTE}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#2a1d10';
      ctx.fillText('Aliento', 16, h * 0.88 - 20);
      textoCentro(`Pulso ${Math.min(mj.siguiente + 1, mj.pulsos)} de ${mj.pulsos}`, h * 0.12, 18, '#1d2430');
    }

    function dibujarRunas(mj) {
      const w = view.width;
      const h = view.height;
      fondoMinijuego('#2a2633', '#423a4f');
      const cx = w / 2;
      const cy = h * 0.4;
      const radio = Math.min(w, h) * 0.24;
      ctx.fillStyle = '#6c6577';
      ctx.beginPath();
      ctx.ellipse(cx, cy, radio * 1.45, radio * 1.3, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < mj.runas; i++) {
        const a = -Math.PI / 2 + i * Math.PI * 2 / mj.runas;
        const x = cx + Math.cos(a) * radio;
        const y = cy + Math.sin(a) * radio;
        const encendida = mj.iluminada === i || (mj.pulsada && mj.pulsada.i === i && mj.t - mj.pulsada.t < 0.25);
        const fallo = mj.pulsada && !mj.pulsada.bien && mj.pulsada.i === i && mj.t - mj.pulsada.t < 0.5;
        if (encendida) {
          ctx.fillStyle = fallo ? 'rgba(255, 90, 70, 0.5)' : 'rgba(140, 220, 255, 0.45)';
          ctx.beginPath();
          ctx.arc(x, y, radio * 0.42, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.font = `700 ${Math.round(radio * 0.38)}px ${FUENTE}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = encendida ? '#ffffff' : '#2b2633';
        ctx.fillText(SIMBOLOS[i], x, y);
      }
      const texto = mj.estado === 'mostrar' ? 'Memoriza la secuencia…' : mj.estado === 'repetir' ? `Repite: ${mj.entrada} de ${mj.secuencia.length}` : (mj.completa ? '¡Correcto!' : 'Fallaste');
      textoCentro(texto, h * 0.08, 18);
      textoCentro(`Ronda ${Math.min(mj.ronda + 1, mj.rondas)} de ${mj.rondas}`, h * 0.75, 14, '#c8bda6');
    }

    function dibujarMeditacion(mj) {
      const w = view.width;
      const h = view.height;
      fondoMinijuego('#1f2a3d', '#3b3550');
      const top = h * 0.12;
      const alto = h * 0.62;
      const cx = w / 2;
      const ancho = Math.min(120, w * 0.22);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      roundRect(ctx, cx - ancho / 2, top, ancho, alto, 16);
      ctx.fill();
      const yBanda = top + alto * (1 - mj.centro - mj.ancho / 2);
      ctx.fillStyle = mj.dentro ? 'rgba(120, 200, 255, 0.4)' : 'rgba(120, 200, 255, 0.22)';
      ctx.fillRect(cx - ancho / 2, yBanda, ancho, alto * mj.ancho);
      const yLlama = top + alto * (1 - mj.y);
      const parpadeo = reducedMotion() ? 1 : 1 + Math.sin(mj.t * 18) * 0.08;
      const g = ctx.createRadialGradient(cx, yLlama, 2, cx, yLlama, 26 * parpadeo);
      g.addColorStop(0, '#fff6c0');
      g.addColorStop(0.4, '#ffb347');
      g.addColorStop(1, 'rgba(255, 120, 40, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, yLlama, 26 * parpadeo, 0, Math.PI * 2);
      ctx.fill();
      if (mj.rafaga) {
        ctx.strokeStyle = 'rgba(230, 240, 255, 0.6)';
        ctx.lineWidth = 3;
        for (let i = 0; i < 3; i++) {
          const y = yLlama + (i - 1) * 16;
          const x = mj.rafaga > 0 ? cx - ancho : cx + ancho;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + (mj.rafaga > 0 ? 20 : -20), y - mj.rafaga * 10);
          ctx.stroke();
        }
      }
      // Figura sentada.
      ctx.fillStyle = '#c9b48f';
      ctx.beginPath();
      ctx.arc(cx, h * 0.83, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx, h * 0.93, 36, 16, 0, Math.PI, 0);
      ctx.fill();
      barraTiempo(1 - mj.t / mj.duracion);
      textoCentro(mj.dentro ? 'Calma' : 'Recupera la calma', h * 0.06 + 6, 16, mj.dentro ? '#9fd8ff' : '#ffb59a');
    }

    function dibujarCharla(mj) {
      const w = view.width;
      const h = view.height;
      fondoMinijuego('#3a2416', '#5a3a22');
      ctx.fillStyle = 'rgba(255, 200, 120, 0.12)';
      ctx.beginPath();
      ctx.arc(w * 0.15, h * 0.2, 60, 0, Math.PI * 2);
      ctx.arc(w * 0.85, h * 0.2, 60, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#6b4526';
      ctx.fillRect(0, h * 0.78, w, h * 0.22);
      figuraHumana(ctx, w * 0.5, h * 0.8, clamp(h / 500, 0.45, 1), '#5a6a7a', (c, s) => {
        c.fillStyle = '#3a2a1a';
        c.fillRect(-20 * s, -124 * s, 40 * s, 8 * s);
        c.fillRect(-12 * s, -140 * s, 24 * s, 18 * s);
      });
      if (mj.estado === 'pregunta') {
        const f = clamp(mj.reloj / mj.tiempo, 0, 1);
        ctx.strokeStyle = f > 0.3 ? '#e0a84f' : '#ff6b5b';
        ctx.lineWidth = 6;
        ctx.beginPath();
        // Reloj de la ronda sobre el parroquiano, lejos de los botones de la esquina.
        ctx.arc(w / 2, h * 0.45, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f);
        ctx.stroke();
      }
      textoCentro(`Parroquiano ${Math.min(mj.ronda + 1, mj.rondas)} de ${mj.rondas}`, 22, 15, '#e9d3a6');
    }

    function dibujarMinijuego(estado) {
      const mj = estado.mj;
      if (!mj) return;
      ({
        lenador: dibujarLenador,
        dianas: dibujarDianas,
        carrera: dibujarCarrera,
        runas: dibujarRunas,
        meditacion: dibujarMeditacion,
        charla: dibujarCharla
      })[mj.tipo](mj);
    }

    /* --- Efectos --- */

    function efecto(datosEfecto) {
      if (datosEfecto.tipo === 'dados') {
        dados = { a: datosEfecto.a, b: datosEfecto.b, edad: 0 };
      } else if (datosEfecto.tipo === 'texto') {
        const enemigo = datosEfecto.quien === 'enemigo';
        efectos.push({
          texto: datosEfecto.texto,
          color: datosEfecto.color || '#f7efdc',
          x: view.width * (enemigo ? 0.7 : 0.27),
          y: view.height * 0.45,
          edad: 0,
          grande: Boolean(datosEfecto.grande)
        });
        if (datosEfecto.golpe) temblor = { quien: datosEfecto.quien, edad: 0 };
      } else if (datosEfecto.tipo === 'saltar') {
        camara.lista = false;
      }
    }

    function dibujarEfectos(dt) {
      if (dados) {
        dados.edad += dt;
        if (dados.edad > 2.4) dados = null;
      }
      temblor.edad += dt;
      efectos = efectos.filter(item => item.edad < 1.3);
      efectos.forEach(item => {
        item.edad += dt;
        const subida = reducedMotion() ? 0 : item.edad * 50;
        ctx.save();
        ctx.globalAlpha = clamp(1.3 - item.edad, 0, 1);
        ctx.font = `800 ${item.grande ? 30 : 22}px ${FUENTE}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(15, 10, 5, 0.8)';
        ctx.strokeText(item.texto, item.x, item.y - subida);
        ctx.fillStyle = item.color;
        ctx.fillText(item.texto, item.x, item.y - subida);
        ctx.restore();
      });
    }

    /* --- Entrada --- */

    function draw(estado, dt = 0) {
      if (!view.width || !view.height || !estado || !estado.partida) return;
      tiempo += dt;
      ctx.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
      const modo = estado.modo;
      if (modo === 'combate') dibujarCombate(estado);
      else if (modo === 'pueblo') dibujarPueblo(estado);
      else if (modo === 'minijuego') dibujarMinijuego(estado);
      else {
        dibujarMapa(estado, dt);
        if (modo === 'evento') {
          ctx.fillStyle = 'rgba(12, 10, 8, 0.55)';
          ctx.fillRect(0, 0, view.width, view.height);
          const nombre = estado.titulo || '';
          if (nombre) titulo(nombre);
          icono(ctx, 'evento', view.width / 2, view.height / 2, Math.min(view.width, view.height) * 0.4, false);
        }
      }
      if (modo === 'combate') dibujarEfectos(dt);
      else if (efectos.length || dados) {
        efectos = [];
        dados = null;
      }
    }

    return { view, resize, draw, celdaEn, efecto, SIMBOLOS, tiempo: () => tiempo };
  }

  root.RpgRender = { createRenderer, SIMBOLOS, CLASE_COLOR };
})(typeof self !== 'undefined' ? self : this);
