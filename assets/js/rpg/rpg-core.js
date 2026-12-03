/**
 * RPG: lógica del juego, sin DOM.
 *
 * - La partida es un objeto JSON puro (se guarda tal cual en localStorage).
 * - Toda la aleatoriedad sale de un generador con semilla (mulberry32) cuyo estado va
 *   dentro de la partida: recargar la página no vuelve a tirar los dados.
 * - Las acciones reciben la hora real («ahora», en ms) en lugar de leer el reloj, así que
 *   el descanso funciona con la página cerrada y todo se puede probar en Node.
 * - Las acciones devuelven { ok, motivo? } y dejan avisos en partida.eventos para el sonido
 *   y la interfaz.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rpg-datos.js'));
  } else {
    root.RpgCore = factory(root.RpgDatos);
  }
})(typeof self !== 'undefined' ? self : this, function (datos) {
  'use strict';

  const {
    ESTADISTICAS, CLASES, MINIJUEGOS, MAPA, LUGARES, CAMINOS, RAREZAS, OBJETOS, RANURAS,
    ENEMIGOS, JEFES, TIENDAS, POSADA, PNJ, MISIONES, EVENTOS, LOGROS, CARACTERES, INICIO
  } = datos;

  const VERSION = 1;
  const ENERGIA_MAX = 100;
  const COSTE_ENTRENO = 20;
  const COSTE_CAZA = 5;
  const RADIO = MAPA.radio;
  const LADO = RADIO * 2 + 1;
  const IDS_EST = ESTADISTICAS.map(est => est.id);
  const NIVELES_CERCANIA = { dentro: '#2ECC71', cerca: '#FFD700', lejos: '#FFA500', fuera: '#FF7F50' };
  const DIRECCIONES = { norte: [0, 1], sur: [0, -1], este: [1, 0], oeste: [-1, 0] };

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const redondear1 = value => Math.round(value * 10) / 10;

  /* --- Azar con semilla --- */

  // mulberry32, como en Billar. El estado se guarda en objeto.rng para poder serializarlo.
  function azar(objeto) {
    objeto.rng = (objeto.rng + 0x6D2B79F5) | 0;
    let t = Math.imul(objeto.rng ^ (objeto.rng >>> 15), 1 | objeto.rng);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function createRandom(seed) {
    const estado = { rng: seed | 0 };
    return () => azar(estado);
  }

  const entero = (objeto, min, max) => min + Math.floor(azar(objeto) * (max - min + 1));
  const d6 = objeto => entero(objeto, 1, 6);

  function elegirPeso(objeto, opciones) {
    const total = opciones.reduce((suma, [, peso]) => suma + peso, 0);
    let tirada = azar(objeto) * total;
    for (const [valor, peso] of opciones) {
      tirada -= peso;
      if (tirada < 0) return valor;
    }
    return opciones[opciones.length - 1][0];
  }

  /* --- Mapa: terreno fijo, igual para todo el mundo --- */

  const TERRENOS = {
    prado: { nombre: 'Prado', coste: 1, encuentro: 0.12 },
    camino: { nombre: 'Camino', coste: 1, encuentro: 0.06 },
    bosque: { nombre: 'Bosque', coste: 1, encuentro: 0.12 },
    colinas: { nombre: 'Colinas', coste: 2, encuentro: 0.12 },
    agua: { nombre: 'Agua', coste: 0, encuentro: 0 }
  };

  const indice = (x, y) => (y + RADIO) * LADO + (x + RADIO);
  const dentroMapa = (x, y) => Math.abs(x) <= RADIO && Math.abs(y) <= RADIO;
  const distancia = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));
  const LUGAR_POR_ID = Object.fromEntries(LUGARES.map(lugar => [lugar.id, lugar]));
  const LUGAR_EN = new Map(LUGARES.map(lugar => [indice(lugar.x, lugar.y), lugar]));

  function generarMapa() {
    const random = createRandom(MAPA.semilla);
    // Ruido de valor: una rejilla gruesa interpolada da manchas suaves de terreno.
    const ruido = paso => {
      const n = Math.ceil(LADO / paso) + 2;
      const rejilla = Array.from({ length: n * n }, () => random());
      return (x, y) => {
        const gx = (x + RADIO) / paso;
        const gy = (y + RADIO) / paso;
        const x0 = Math.floor(gx);
        const y0 = Math.floor(gy);
        const fx = gx - x0;
        const fy = gy - y0;
        const s = t => t * t * (3 - 2 * t);
        const v = (i, j) => rejilla[j * n + i];
        const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * s(fx);
        const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * s(fx);
        return a + (b - a) * s(fy);
      };
    };
    const altura = ruido(5);
    const vegetacion = ruido(4);
    const celdas = new Array(LADO * LADO);
    for (let y = -RADIO; y <= RADIO; y++) {
      for (let x = -RADIO; x <= RADIO; x++) {
        const h = altura(x, y);
        const v = vegetacion(x, y);
        let terreno = 'prado';
        if (h < 0.25) terreno = 'agua';
        else if (h > 0.76) terreno = 'colinas';
        else if (v > 0.58) terreno = 'bosque';
        celdas[indice(x, y)] = terreno;
      }
    }
    const pintar = (cx, cy, radio, terreno) => {
      for (let y = cy - radio; y <= cy + radio; y++) {
        for (let x = cx - radio; x <= cx + radio; x++) {
          if (dentroMapa(x, y)) celdas[indice(x, y)] = terreno;
        }
      }
    };
    // Cada lugar tiene su paisaje: la Montaña entre colinas, la Tejedora en el bosque…
    pintar(-7, 10, 2, 'colinas');
    pintar(10, 10, 2, 'bosque');
    pintar(-11, -10, 1, 'colinas');
    LUGARES.forEach(lugar => {
      for (let y = lugar.y - 1; y <= lugar.y + 1; y++) {
        for (let x = lugar.x - 1; x <= lugar.x + 1; x++) {
          if (dentroMapa(x, y) && celdas[indice(x, y)] === 'agua') celdas[indice(x, y)] = 'prado';
        }
      }
      celdas[indice(lugar.x, lugar.y)] = lugar.tipo === 'pueblo' ? 'camino' : celdas[indice(lugar.x, lugar.y)];
    });
    // Caminos entre pueblos: avanza por el eje con más distancia pendiente.
    CAMINOS.forEach(([desde, hasta]) => {
      const a = LUGAR_POR_ID[desde];
      const b = LUGAR_POR_ID[hasta];
      let x = a.x;
      let y = a.y;
      while (x !== b.x || y !== b.y) {
        if (Math.abs(b.x - x) >= Math.abs(b.y - y)) x += Math.sign(b.x - x);
        else y += Math.sign(b.y - y);
        celdas[indice(x, y)] = 'camino';
      }
    });
    // Todo lugar debe poder alcanzarse desde Castanal: si no, se abre paso hacia el centro.
    const alcanzables = () => {
      const visto = new Uint8Array(LADO * LADO);
      const cola = [[0, 0]];
      visto[indice(0, 0)] = 1;
      while (cola.length) {
        const [x, y] = cola.shift();
        for (const [dx, dy] of Object.values(DIRECCIONES)) {
          const nx = x + dx;
          const ny = y + dy;
          if (!dentroMapa(nx, ny) || visto[indice(nx, ny)] || celdas[indice(nx, ny)] === 'agua') continue;
          visto[indice(nx, ny)] = 1;
          cola.push([nx, ny]);
        }
      }
      return visto;
    };
    let visto = alcanzables();
    LUGARES.forEach(lugar => {
      let x = lugar.x;
      let y = lugar.y;
      while (!visto[indice(x, y)]) {
        if (celdas[indice(x, y)] === 'agua') celdas[indice(x, y)] = 'prado';
        if (Math.abs(x) >= Math.abs(y)) x -= Math.sign(x);
        else y -= Math.sign(y);
      }
      visto = alcanzables();
    });
    // El agua que no toca ninguna zona alcanzable se queda; las islas sin acceso se inundan.
    for (let i = 0; i < celdas.length; i++) {
      if (!visto[i] && celdas[i] !== 'agua') celdas[i] = 'agua';
    }
    return celdas;
  }

  const MUNDO = generarMapa();

  function terrenoEn(x, y) {
    return dentroMapa(x, y) ? MUNDO[indice(x, y)] : null;
  }

  const lugarEn = (x, y) => LUGAR_EN.get(indice(x, y)) || null;

  function zona(x, y) {
    const d = distancia(x, y, 0, 0);
    if (d <= 3) return 0;
    if (d <= 6) return 1;
    if (d <= 9) return 2;
    return 3;
  }

  /* --- Personaje --- */

  function bonoEquipo(partida, est) {
    let bono = 0;
    RANURAS.forEach(ranura => {
      const id = partida.equipo[ranura];
      if (id && OBJETOS[id] && OBJETOS[id].est === est) bono += OBJETOS[id].bono;
    });
    return bono;
  }

  const valor = (partida, est) => partida.est[est].v;
  const total = (partida, est) => partida.est[est].v + bonoEquipo(partida, est);
  const nivel = partida => IDS_EST.reduce((suma, est) => suma + partida.est[est].v, 0);
  const vidaMaxima = partida => 10 + 5 * total(partida, 'con');
  const puntosNecesarios = v => 1 + Math.floor(v / 3);
  const hora = partida => partida.horas % 24;
  const dia = partida => Math.floor(partida.horas / 24) + 1;
  const esDeNoche = partida => hora(partida) >= 20 || hora(partida) < 6;

  function evento(partida, tipo, extra) {
    partida.eventos.push(Object.assign({ tipo }, extra));
  }

  function nuevaPartida({ seed, nombre, clase, ahora } = {}) {
    const semilla = Number.isFinite(seed) ? seed >>> 0 : Math.floor(Math.random() * 4294967296);
    const claseId = CLASES[clase] ? clase : 'guerrero';
    const est = {};
    IDS_EST.forEach(id => {
      est[id] = { v: id === CLASES[claseId].est ? 3 : 1, prog: 0 };
    });
    const partida = {
      version: VERSION,
      semilla,
      rng: semilla | 0,
      creada: Number.isFinite(ahora) ? ahora : 0,
      nombre: limpiarNombre(nombre),
      clase: claseId,
      est,
      vida: 0,
      energia: ENERGIA_MAX,
      descanso: null,
      entreno: null,
      x: 0,
      y: 0,
      horas: INICIO.horas,
      carne: INICIO.carne,
      oro: INICIO.oro,
      inventario: Object.assign({}, INICIO.objetos),
      equipo: { arma: null, armadura: null, accesorio: null },
      vistos: '0'.repeat(LADO * LADO),
      conocidos: ['castanal'],
      completados: [],
      progreso: {},
      temas: {},
      misiones: {},
      logros: [],
      medallas: {},
      tiendas: {},
      ultimoPueblo: 'castanal',
      escena: null,
      fin: false,
      cuenta: { pasos: 0, cazas: 0, victorias: 0, huidas: 0, muertes: 0, amaneceres: 0, sesiones: 0 },
      eventos: []
    };
    partida.vida = vidaMaxima(partida);
    revelarAlrededor(partida);
    partida.eventos.length = 0;
    return partida;
  }

  function limpiarNombre(nombre) {
    const texto = typeof nombre === 'string' ? nombre.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20) : '';
    return texto || 'Aventurero';
  }

  /* --- Tiempo de juego y descanso --- */

  function avanzarHoras(partida, cantidad) {
    if (cantidad <= 0) return;
    const antes = partida.horas;
    const despues = antes + cantidad;
    const amaneceres = Math.floor((despues - 6) / 24) - Math.floor((antes - 6) / 24);
    const anocheceres = Math.floor((despues - 20) / 24) - Math.floor((antes - 20) / 24);
    partida.horas = despues;
    if (amaneceres > 0) {
      partida.cuenta.amaneceres += amaneceres;
      evento(partida, 'amanecer');
    } else if (anocheceres > 0) {
      evento(partida, 'anochecer');
    }
  }

  function ritmoDescanso(partida) {
    return 1 + 0.05 * total(partida, 'pie');
  }

  // Aplica el descanso según el tiempo real transcurrido (también con la página cerrada).
  function actualizar(partida, ahora) {
    const descanso = partida.descanso;
    if (!descanso || !Number.isFinite(ahora)) return false;
    if (ahora < descanso.desde) descanso.desde = ahora;
    const segundos = (ahora - descanso.desde) / 1000;
    const ritmo = ritmoDescanso(partida);
    const vida = Math.min(vidaMaxima(partida), descanso.vida0 + Math.floor(segundos * ritmo));
    const energia = Math.min(ENERGIA_MAX, descanso.energia0 + Math.floor(segundos * ritmo / 2));
    const horas = descanso.horas0 + Math.floor(segundos / 10);
    const cambio = vida !== partida.vida || energia !== partida.energia || horas !== partida.horas;
    partida.vida = Math.max(partida.vida, vida);
    partida.energia = Math.max(partida.energia, energia);
    avanzarHoras(partida, horas - partida.horas);
    if (partida.vida >= vidaMaxima(partida) && partida.energia >= ENERGIA_MAX) {
      partida.descanso = null;
      evento(partida, 'recuperado');
      revisarLogros(partida);
      return true;
    }
    return cambio;
  }

  function descansar(partida, ahora) {
    if (partida.escena) return { ok: false, motivo: 'Ahora no puedes descansar.' };
    if (partida.descanso) return { ok: false, motivo: 'Ya estás descansando.' };
    if (partida.vida >= vidaMaxima(partida) && partida.energia >= ENERGIA_MAX) {
      return { ok: false, motivo: 'No necesitas descansar.' };
    }
    partida.descanso = { desde: ahora, vida0: partida.vida, energia0: partida.energia, horas0: partida.horas };
    evento(partida, 'descanso');
    return { ok: true };
  }

  function levantarse(partida, ahora) {
    if (!partida.descanso) return { ok: false, motivo: 'No estás descansando.' };
    actualizar(partida, ahora);
    partida.descanso = null;
    evento(partida, 'levantarse');
    return { ok: true };
  }

  // Segundos que faltan para recuperarse del todo (para la interfaz).
  function tiempoRecuperacion(partida) {
    const ritmo = ritmoDescanso(partida);
    const vida = (vidaMaxima(partida) - partida.vida) / ritmo;
    const energia = (ENERGIA_MAX - partida.energia) * 2 / ritmo;
    return Math.max(0, Math.ceil(Math.max(vida, energia)));
  }

  /* --- Exploración --- */

  function marcarVisto(partida, x, y) {
    if (!dentroMapa(x, y)) return;
    const i = indice(x, y);
    if (partida.vistos[i] === '1') return;
    partida.vistos = partida.vistos.slice(0, i) + '1' + partida.vistos.slice(i + 1);
  }

  function conocer(partida, id) {
    if (!LUGAR_POR_ID[id] || partida.conocidos.includes(id)) return false;
    partida.conocidos.push(id);
    evento(partida, 'revelado', { id, nombre: LUGAR_POR_ID[id].nombre });
    return true;
  }

  function revelarAlrededor(partida) {
    const radio = esDeNoche(partida) ? 1 : 2;
    for (let y = partida.y - radio; y <= partida.y + radio; y++) {
      for (let x = partida.x - radio; x <= partida.x + radio; x++) {
        marcarVisto(partida, x, y);
        const lugar = lugarEn(x, y);
        if (lugar) conocer(partida, lugar.id);
      }
    }
  }

  const visto = (partida, x, y) => dentroMapa(x, y) && partida.vistos[indice(x, y)] === '1';
  const completado = (partida, id) => partida.completados.includes(id);

  // Lugar más cercano de cada tipo que aún tiene algo que hacer (los pueblos siempre cuentan).
  function cercania(partida) {
    const resultado = {};
    ['pueblo', 'jefe', 'evento'].forEach(tipo => {
      let mejor = null;
      LUGARES.forEach(lugar => {
        if (lugar.tipo !== tipo || (tipo !== 'pueblo' && completado(partida, lugar.id))) return;
        const d = distancia(partida.x, partida.y, lugar.x, lugar.y);
        if (!mejor || d < mejor.d) mejor = { d, lugar };
      });
      if (!mejor) {
        resultado[tipo] = { nivel: 'ninguno', texto: 'Ninguno', d: null, color: '#8a8f98' };
        return;
      }
      let nivelCercania = 'fuera';
      if (mejor.d === 0) nivelCercania = 'dentro';
      else if (mejor.d <= 2) nivelCercania = 'cerca';
      else if (mejor.d <= 4) nivelCercania = 'lejos';
      const textos = { dentro: 'Dentro', cerca: 'Cerca', lejos: 'Lejos', fuera: 'Fuera' };
      resultado[tipo] = { nivel: nivelCercania, texto: textos[nivelCercania], d: mejor.d, color: NIVELES_CERCANIA[nivelCercania] };
    });
    return resultado;
  }

  function puedeActuar(partida) {
    if (partida.escena) return 'Termina primero lo que estás haciendo.';
    if (partida.descanso) return 'Estás descansando: levántate primero.';
    if (partida.entreno) return 'Estás entrenando.';
    return null;
  }

  function mover(partida, direccion) {
    const bloqueo = puedeActuar(partida);
    if (bloqueo) return { ok: false, motivo: bloqueo };
    const delta = DIRECCIONES[direccion];
    if (!delta) return { ok: false, motivo: 'Dirección desconocida.' };
    const nx = partida.x + delta[0];
    const ny = partida.y + delta[1];
    const terreno = terrenoEn(nx, ny);
    if (!terreno) return { ok: false, motivo: 'Ahí se acaba el mapa.' };
    if (terreno === 'agua') return { ok: false, motivo: 'No puedes cruzar el agua.' };
    const coste = TERRENOS[terreno].coste;
    if (partida.carne < coste) return { ok: false, motivo: '¡No tienes carne suficiente! Caza o compra provisiones.' };
    partida.carne -= coste;
    partida.x = nx;
    partida.y = ny;
    partida.cuenta.pasos++;
    evento(partida, 'paso', { terreno, coste });
    avanzarHoras(partida, 1);
    revelarAlrededor(partida);
    const lugar = lugarEn(nx, ny);
    if (lugar) {
      evento(partida, 'llegada', { id: lugar.id, nombre: lugar.nombre, clase: lugar.tipo });
    } else {
      tirarEncuentro(partida, terreno);
    }
    revisarLogros(partida);
    return { ok: true };
  }

  function tirarEncuentro(partida, terreno) {
    let probabilidad = TERRENOS[terreno].encuentro;
    if (esDeNoche(partida)) probabilidad *= 1.5;
    if (azar(partida) >= probabilidad) return;
    if (azar(partida) < 0.65) {
      const noche = esDeNoche(partida) ? 1.5 : 1;
      let tabla = [['lobo', 0.25], ['oso', 0.05], ['bandido', 0.7 * noche]];
      if (terreno === 'bosque') tabla = [['lobo', 0.45], ['oso', 0.2], ['bandido', 0.35 * noche]];
      else if (terreno === 'colinas') tabla = [['lobo', 0.3], ['oso', 0.2], ['bandido', 0.5 * noche]];
      empezarCombate(partida, crearEnemigo(partida, elegirPeso(partida, tabla), zona(partida.x, partida.y)), 'camino');
    } else {
      const tabla = Object.entries(EVENTOS).filter(([, ev]) => !ev.fijo).map(([id, ev]) => [id, ev.peso]);
      empezarEvento(partida, elegirPeso(partida, tabla));
    }
  }

  function cazar(partida) {
    const bloqueo = puedeActuar(partida);
    if (bloqueo) return { ok: false, motivo: bloqueo };
    if (partida.energia < COSTE_CAZA) return { ok: false, motivo: 'Estás sin energía: descansa un poco.' };
    partida.energia -= COSTE_CAZA;
    partida.cuenta.cazas++;
    avanzarHoras(partida, 1);
    const bosque = terrenoEn(partida.x, partida.y) === 'bosque';
    if (azar(partida) < (bosque ? 0.4 : 0.3)) {
      const tabla = bosque ? [['conejo', 0.5], ['lobo', 0.32], ['oso', 0.18]] : [['conejo', 0.6], ['lobo', 0.28], ['oso', 0.12]];
      empezarCombate(partida, crearEnemigo(partida, elegirPeso(partida, tabla), zona(partida.x, partida.y)), 'caza');
    } else {
      const carne = 1 + entero(partida, 1, 3) + (bosque ? 1 : 0);
      partida.carne += carne;
      evento(partida, 'caza', { carne });
    }
    revisarLogros(partida);
    return { ok: true };
  }

  function entrar(partida) {
    const bloqueo = puedeActuar(partida);
    if (bloqueo) return { ok: false, motivo: bloqueo };
    const lugar = lugarEn(partida.x, partida.y);
    if (!lugar) return { ok: false, motivo: 'Aquí no hay ningún lugar al que entrar.' };
    if (lugar.tipo === 'pueblo') {
      partida.escena = { tipo: 'pueblo', id: lugar.id };
      partida.ultimoPueblo = lugar.id;
      evento(partida, 'pueblo', { id: lugar.id, nombre: lugar.nombre });
      return { ok: true };
    }
    if (completado(partida, lugar.id)) return { ok: false, motivo: 'Aquí ya no queda nada por hacer.' };
    if (lugar.tipo === 'jefe') {
      empezarCombate(partida, crearJefe(lugar.id), 'jefe');
      return { ok: true };
    }
    empezarEvento(partida, lugar.id);
    return { ok: true };
  }

  /* --- Combate --- */

  function crearEnemigo(partida, id, zonaEnemigo) {
    const tipo = ENEMIGOS[id];
    const puntos = tipo.base + tipo.incremento * zonaEnemigo;
    const stats = [0, 0, 0];
    for (let i = 0; i < puntos; i++) {
      stats[elegirPeso(partida, [[0, tipo.pesos[0]], [1, tipo.pesos[1]], [2, tipo.pesos[2]]])]++;
    }
    const vidaMax = 6 + 4 * stats[2];
    return { id, nombre: tipo.nombre, nivel: puntos, fue: stats[0], des: stats[1], con: stats[2], vida: vidaMax, vidaMax, jefe: false, zona: zonaEnemigo };
  }

  function crearJefe(id) {
    const jefe = JEFES[id];
    const vidaMax = 6 + 4 * jefe.con;
    return { id, nombre: jefe.nombre, nivel: jefe.fue + jefe.des + jefe.con, fue: jefe.fue, des: jefe.des, con: jefe.con, vida: vidaMax, vidaMax, jefe: true, zona: 3 };
  }

  function empezarCombate(partida, enemigo, origen) {
    partida.escena = { tipo: 'combate', origen, enemigo, intentos: 0, danoRecibido: 0, ronda: 0, ultimo: null, ultimoEnemigo: null };
    evento(partida, 'combate', { enemigo: enemigo.nombre, id: enemigo.id, jefe: enemigo.jefe, origen });
  }

  const statsJugador = partida => ({ fue: total(partida, 'fue'), des: total(partida, 'des'), con: total(partida, 'con') });

  // Tirada de ataque: Des + 1d6 contra Des + 1d6 (el empate es acierto) y daño Fue + 1d6 − ⌊Con/3⌋.
  function golpe(partida, atacante, defensor) {
    const dadoAtaque = d6(partida);
    const dadoDefensa = d6(partida);
    const acierto = atacante.des + dadoAtaque >= defensor.des + dadoDefensa;
    let dano = 0;
    let dadoDano = 0;
    let critico = false;
    if (acierto) {
      dadoDano = d6(partida);
      dano = atacante.fue + dadoDano - Math.floor(defensor.con / 3);
      if (dadoAtaque === 6) {
        critico = true;
        dano += d6(partida);
      }
      dano = Math.max(1, dano);
    }
    return { dadoAtaque, dadoDefensa, dadoDano, acierto, critico, dano };
  }

  function combateActivo(partida) {
    return partida.escena && partida.escena.tipo === 'combate' ? partida.escena : null;
  }

  function ataqueEnemigo(partida) {
    const escena = partida.escena;
    const enemigo = escena.enemigo;
    const tirada = golpe(partida, enemigo, statsJugador(partida));
    partida.vida = Math.max(0, partida.vida - tirada.dano);
    escena.danoRecibido += tirada.dano;
    escena.ultimoEnemigo = Object.assign({ quien: 'enemigo' }, tirada);
    evento(partida, 'golpe', Object.assign({ quien: 'enemigo', nombre: enemigo.nombre }, tirada));
    if (partida.vida <= 0) {
      evento(partida, 'derrota', { enemigo: enemigo.nombre });
      morir(partida);
    }
  }

  function atacar(partida) {
    const escena = combateActivo(partida);
    if (!escena) return { ok: false, motivo: 'No estás en combate.' };
    const enemigo = escena.enemigo;
    escena.ronda++;
    escena.intentos = 0;
    escena.ultimoEnemigo = null;
    const tirada = golpe(partida, statsJugador(partida), enemigo);
    enemigo.vida = Math.max(0, enemigo.vida - tirada.dano);
    escena.ultimo = Object.assign({ quien: 'jugador' }, tirada);
    evento(partida, 'golpe', Object.assign({ quien: 'jugador', nombre: enemigo.nombre }, tirada));
    if (enemigo.vida <= 0) ganarCombate(partida);
    else ataqueEnemigo(partida);
    revisarLogros(partida);
    return { ok: true };
  }

  function probabilidadHuida(partida) {
    const escena = combateActivo(partida);
    if (!escena) return 0;
    const ventaja = total(partida, 'des') + Math.floor(total(partida, 'int') / 3) + 2 * escena.intentos
      - escena.enemigo.des - (escena.enemigo.jefe ? 3 : 0);
    let casos = 0;
    for (let a = 1; a <= 6; a++) {
      for (let b = 1; b <= 6; b++) if (ventaja + a >= b) casos++;
    }
    return casos / 36;
  }

  // Huir: Des + 1d6 + ⌊Int/3⌋ + 2 por intento fallido contra Des + 1d6 (+3 si es jefe).
  function huir(partida) {
    const escena = combateActivo(partida);
    if (!escena) return { ok: false, motivo: 'No estás en combate.' };
    const enemigo = escena.enemigo;
    escena.ronda++;
    const dadoJugador = d6(partida);
    const dadoEnemigo = d6(partida);
    const exito = total(partida, 'des') + dadoJugador + Math.floor(total(partida, 'int') / 3) + 2 * escena.intentos
      >= enemigo.des + dadoEnemigo + (enemigo.jefe ? 3 : 0);
    evento(partida, 'huida', { exito, dadoJugador, dadoEnemigo });
    if (exito) {
      partida.cuenta.huidas++;
      partida.escena = null;
    } else {
      escena.intentos++;
      escena.ultimo = { quien: 'huida', dadoAtaque: dadoJugador, dadoDefensa: dadoEnemigo, acierto: false, dano: 0 };
      ataqueEnemigo(partida);
    }
    return { ok: true, exito };
  }

  function ganarCombate(partida) {
    const escena = partida.escena;
    const enemigo = escena.enemigo;
    const botin = { oro: 0, carne: 0, objetos: {} };
    if (enemigo.jefe) {
      const jefe = JEFES[enemigo.id];
      botin.oro = jefe.oro;
      Object.assign(botin.objetos, jefe.objetos);
      if (!completado(partida, enemigo.id)) partida.completados.push(enemigo.id);
    } else {
      const tipo = ENEMIGOS[enemigo.id];
      if (tipo.oro) botin.oro = 2 + 3 * enemigo.zona + d6(partida);
      if (tipo.carne) botin.carne = tipo.carne;
      if (tipo.piel) botin.objetos[tipo.piel] = 1;
    }
    partida.oro += botin.oro;
    partida.carne += botin.carne;
    Object.entries(botin.objetos).forEach(([id, cantidad]) => anadirObjeto(partida, id, cantidad));
    partida.cuenta.victorias++;
    const intacto = escena.danoRecibido === 0;
    partida.escena = null;
    evento(partida, 'victoria', { enemigo: enemigo.nombre, id: enemigo.id, jefe: enemigo.jefe, botin, intacto });
    if (intacto) desbloquear(partida, 'intacto');
    if (enemigo.jefe && JEFES[enemigo.id].final && !partida.fin) {
      partida.fin = true;
      evento(partida, 'fin');
    }
  }

  // Al caer: se pierde 1 punto de una estadística al azar (nunca por debajo de 1)
  // y se despierta en el último pueblo visitado con media vida.
  function morir(partida) {
    const candidatas = IDS_EST.filter(id => partida.est[id].v > 1);
    let perdida = null;
    if (candidatas.length) {
      perdida = candidatas[Math.floor(azar(partida) * candidatas.length)];
      partida.est[perdida].v--;
      partida.est[perdida].prog = 0;
    }
    const pueblo = LUGAR_POR_ID[partida.ultimoPueblo] || LUGAR_POR_ID.castanal;
    partida.x = pueblo.x;
    partida.y = pueblo.y;
    partida.escena = null;
    partida.descanso = null;
    partida.vida = Math.ceil(vidaMaxima(partida) / 2);
    partida.cuenta.muertes++;
    revelarAlrededor(partida);
    evento(partida, 'muerte', { est: perdida, pueblo: pueblo.nombre });
  }

  /* --- Objetos e inventario --- */

  function anadirObjeto(partida, id, cantidad) {
    if (!OBJETOS[id] || cantidad <= 0) return;
    partida.inventario[id] = (partida.inventario[id] || 0) + cantidad;
  }

  function quitarObjeto(partida, id, cantidad) {
    const queda = (partida.inventario[id] || 0) - cantidad;
    if (queda > 0) partida.inventario[id] = queda;
    else delete partida.inventario[id];
    RANURAS.forEach(ranura => {
      if (partida.equipo[ranura] === id && !partida.inventario[id]) partida.equipo[ranura] = null;
    });
    partida.vida = Math.min(partida.vida, vidaMaxima(partida));
  }

  function aplicarConsumible(partida, objeto) {
    const efectos = [];
    if (objeto.cura) {
      const cura = objeto.cura + Math.floor(total(partida, 'pie') / 3);
      const antes = partida.vida;
      partida.vida = Math.min(vidaMaxima(partida), partida.vida + cura);
      efectos.push(`+${partida.vida - antes} de vida`);
    }
    if (objeto.energia) {
      const antes = partida.energia;
      partida.energia = Math.min(ENERGIA_MAX, partida.energia + objeto.energia);
      efectos.push(`+${partida.energia - antes} de energía`);
    }
    if (objeto.carne) {
      partida.carne += objeto.carne;
      efectos.push(`+${objeto.carne} de carne`);
    }
    return efectos.join(', ');
  }

  function usar(partida, id) {
    const objeto = OBJETOS[id];
    if (!objeto || !(partida.inventario[id] > 0)) return { ok: false, motivo: 'No tienes ese objeto.' };
    const escena = combateActivo(partida);
    if (escena) {
      if (objeto.tipo === 'arrojadizo') {
        escena.ronda++;
        escena.intentos = 0;
        quitarObjeto(partida, id, 1);
        const enemigo = escena.enemigo;
        enemigo.vida = Math.max(0, enemigo.vida - objeto.dano);
        escena.ultimo = { quien: 'jugador', acierto: true, dano: objeto.dano, critico: false, objeto: id };
        evento(partida, 'lanzar', { objeto: objeto.nombre, dano: objeto.dano, nombre: enemigo.nombre });
        if (enemigo.vida <= 0) ganarCombate(partida);
        else ataqueEnemigo(partida);
        revisarLogros(partida);
        return { ok: true };
      }
      if (objeto.tipo !== 'consumible') return { ok: false, motivo: 'Eso no se puede usar en combate.' };
      escena.ronda++;
      quitarObjeto(partida, id, 1);
      const texto = aplicarConsumible(partida, objeto);
      evento(partida, 'usar', { objeto: objeto.nombre, texto });
      ataqueEnemigo(partida);
      return { ok: true };
    }
    if (partida.escena && partida.escena.tipo === 'evento') return { ok: false, motivo: 'Termina primero el evento.' };
    if (objeto.tipo === 'arrojadizo') return { ok: false, motivo: 'Guárdalo para un combate.' };
    if (objeto.tipo !== 'consumible') return { ok: false, motivo: 'Eso no se usa así.' };
    if (objeto.cura && !objeto.energia && partida.vida >= vidaMaxima(partida)) return { ok: false, motivo: 'Ya tienes toda la vida.' };
    if (objeto.energia && partida.energia >= ENERGIA_MAX) return { ok: false, motivo: 'Ya tienes toda la energía.' };
    quitarObjeto(partida, id, 1);
    const texto = aplicarConsumible(partida, objeto);
    evento(partida, 'usar', { objeto: objeto.nombre, texto });
    return { ok: true };
  }

  function equipar(partida, id) {
    const objeto = OBJETOS[id];
    if (!objeto || !RANURAS.includes(objeto.tipo)) return { ok: false, motivo: 'Eso no se puede equipar.' };
    if (!(partida.inventario[id] > 0)) return { ok: false, motivo: 'No tienes ese objeto.' };
    if (combateActivo(partida)) return { ok: false, motivo: 'No hay tiempo para cambiarse en pleno combate.' };
    partida.equipo[objeto.tipo] = id;
    partida.vida = Math.min(partida.vida, vidaMaxima(partida));
    evento(partida, 'equipar', { objeto: objeto.nombre });
    return { ok: true };
  }

  function desequipar(partida, ranura) {
    if (!RANURAS.includes(ranura) || !partida.equipo[ranura]) return { ok: false, motivo: 'No llevas nada ahí.' };
    if (combateActivo(partida)) return { ok: false, motivo: 'No hay tiempo para cambiarse en pleno combate.' };
    partida.equipo[ranura] = null;
    partida.vida = Math.min(partida.vida, vidaMaxima(partida));
    evento(partida, 'equipar', { objeto: null });
    return { ok: true };
  }

  function precioBase(id) {
    const objeto = OBJETOS[id];
    if (Number.isFinite(objeto.precio)) return objeto.precio;
    const calidad = RAREZAS[objeto.rareza].calidad;
    if (RANURAS.includes(objeto.tipo)) return objeto.bono * calidad + 10;
    return (objeto.cura || objeto.dano || 1) * calidad;
  }

  const rebajaCarisma = partida => 0.03 * Math.min(total(partida, 'car'), 10);
  const precioCompra = (partida, id) => Math.max(1, Math.ceil(precioBase(id) * (1 - rebajaCarisma(partida))));
  const precioVenta = (partida, id) => Math.max(1, Math.floor(precioBase(id) * 0.5 * (1 + rebajaCarisma(partida))));

  /* --- Pueblos, tiendas y misiones --- */

  function puebloActual(partida) {
    return partida.escena && partida.escena.tipo === 'pueblo' ? partida.escena.id : null;
  }

  function pnjDelPueblo(partida, pnjId) {
    const pnj = PNJ[pnjId];
    return pnj && pnj.pueblo === puebloActual(partida) ? pnj : null;
  }

  function pnjsDe(puebloId) {
    return Object.keys(PNJ).filter(id => PNJ[id].pueblo === puebloId);
  }

  function existencias(partida, tiendaId) {
    const hoy = dia(partida);
    let tienda = partida.tiendas[tiendaId];
    if (!tienda || tienda.dia !== hoy) {
      tienda = { dia: hoy, stock: Object.assign({}, TIENDAS[tiendaId].stock) };
      partida.tiendas[tiendaId] = tienda;
    }
    return tienda.stock;
  }

  function salirPueblo(partida) {
    if (!puebloActual(partida)) return { ok: false, motivo: 'No estás en un pueblo.' };
    partida.escena = null;
    evento(partida, 'salir');
    return { ok: true };
  }

  const cantidadValida = cantidad => Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= 99;

  function comprar(partida, pnjId, id, cantidad = 1) {
    const pnj = pnjDelPueblo(partida, pnjId);
    if (!pnj || !pnj.tienda) return { ok: false, motivo: 'Aquí no se vende nada.' };
    if (!OBJETOS[id] || !cantidadValida(cantidad)) return { ok: false, motivo: 'Compra no válida.' };
    const stock = existencias(partida, pnj.tienda);
    if (!(stock[id] >= cantidad)) return { ok: false, motivo: 'No queda suficiente.' };
    const precio = precioCompra(partida, id) * cantidad;
    if (partida.oro < precio) return { ok: false, motivo: 'No tienes oro suficiente.' };
    partida.oro -= precio;
    stock[id] -= cantidad;
    if (!stock[id]) delete stock[id];
    anadirObjeto(partida, id, cantidad);
    evento(partida, 'compra', { objeto: OBJETOS[id].nombre, precio });
    return { ok: true };
  }

  function vender(partida, id, cantidad = 1) {
    if (!puebloActual(partida)) return { ok: false, motivo: 'Solo puedes vender en un pueblo.' };
    if (!OBJETOS[id] || !cantidadValida(cantidad)) return { ok: false, motivo: 'Venta no válida.' };
    const tienes = partida.inventario[id] || 0;
    const equipado = RANURAS.some(ranura => partida.equipo[ranura] === id) ? 1 : 0;
    if (tienes - equipado < cantidad) {
      return { ok: false, motivo: equipado && tienes >= cantidad ? 'Quítatelo antes de venderlo.' : 'No tienes suficientes.' };
    }
    const precio = precioVenta(partida, id) * cantidad;
    quitarObjeto(partida, id, cantidad);
    partida.oro += precio;
    evento(partida, 'venta', { objeto: OBJETOS[id].nombre, precio });
    revisarLogros(partida);
    return { ok: true };
  }

  function dormir(partida) {
    if (!puebloActual(partida)) return { ok: false, motivo: 'Solo hay posada en los pueblos.' };
    if (partida.oro < POSADA.precio) return { ok: false, motivo: 'No tienes oro para la posada.' };
    if (partida.vida >= vidaMaxima(partida) && partida.energia >= ENERGIA_MAX) return { ok: false, motivo: 'No tienes sueño.' };
    partida.oro -= POSADA.precio;
    partida.vida = vidaMaxima(partida);
    partida.energia = Math.min(ENERGIA_MAX, partida.energia + POSADA.energia);
    partida.descanso = null;
    // Se despierta a las 8 del día siguiente (o de hoy, si aún es de madrugada).
    const espera = ((8 - hora(partida)) + 24) % 24 || 24;
    avanzarHoras(partida, espera);
    evento(partida, 'posada');
    revisarLogros(partida);
    return { ok: true };
  }

  // Tirada de estadística: total + 1d6 > desafío (como en el original).
  function probabilidad(partida, est, desafio) {
    return clamp((6 - Math.max(0, desafio - total(partida, est))) / 6, 0, 1);
  }

  // Lo que la Inteligencia deja ver de una tirada: nada, una idea o el porcentaje exacto.
  function pistaProbabilidad(partida, est, desafio) {
    const int = total(partida, 'int');
    const p = probabilidad(partida, est, desafio);
    if (int >= 6) return `${Math.round(p * 100)} %`;
    if (int >= 3) return p >= 0.67 ? 'probabilidad alta' : p >= 0.34 ? 'probabilidad media' : 'probabilidad baja';
    return null;
  }

  function tirar(partida, est, desafio) {
    const dado = d6(partida);
    const base = total(partida, est);
    return { est, base, dado, desafio, exito: base + dado > desafio };
  }

  function hablar(partida, pnjId, temaId) {
    const pnj = pnjDelPueblo(partida, pnjId);
    if (!pnj) return { ok: false, motivo: 'No hay nadie con ese nombre aquí.' };
    const tema = pnj.temas.find(item => item.id === temaId);
    if (!tema) return { ok: false, motivo: 'No sabe nada de eso.' };
    const clave = `${pnjId}.${temaId}`;
    const estado = partida.temas[clave];
    if (estado === 'ok') return { ok: true, exito: true, texto: tema.exito, repetido: true };
    if (estado === dia(partida)) return { ok: true, exito: false, texto: '«Ya hemos hablado de eso hoy. Vuelve mañana.»', repetido: true };
    let tirada = null;
    if (tema.est) {
      tirada = tirar(partida, tema.est, tema.desafio);
      evento(partida, 'tirada', tirada);
    }
    const exito = !tirada || tirada.exito;
    if (exito) {
      partida.temas[clave] = 'ok';
      (tema.revela || []).forEach(id => conocer(partida, id));
      Object.entries(tema.objetos || {}).forEach(([id, cantidad]) => anadirObjeto(partida, id, cantidad));
    } else {
      partida.temas[clave] = dia(partida);
    }
    return { ok: true, exito, texto: exito ? tema.exito : tema.fallo, tirada };
  }

  function estadoMision(partida, id) {
    return partida.misiones[id] || null;
  }

  function misionCumplida(partida, id) {
    const objetivo = MISIONES[id].objetivo;
    if (objetivo.tipo === 'jefe' || objetivo.tipo === 'evento') return completado(partida, objetivo.id);
    return (partida.inventario[objetivo.id] || 0) >= objetivo.cantidad;
  }

  function aceptarMision(partida, id) {
    const mision = MISIONES[id];
    if (!mision || !pnjDelPueblo(partida, mision.pnj)) return { ok: false, motivo: 'Nadie te ofrece eso aquí.' };
    if (estadoMision(partida, id)) return { ok: false, motivo: 'Ya conoces esa misión.' };
    partida.misiones[id] = 'activa';
    (mision.revela || []).forEach(lugar => conocer(partida, lugar));
    evento(partida, 'mision', { id, estado: 'activa', titulo: mision.titulo });
    return { ok: true };
  }

  function entregarMision(partida, id) {
    const mision = MISIONES[id];
    if (!mision || !pnjDelPueblo(partida, mision.pnj)) return { ok: false, motivo: 'Aquí no puedes entregarla.' };
    if (estadoMision(partida, id) !== 'activa') return { ok: false, motivo: 'No tienes esa misión activa.' };
    if (!misionCumplida(partida, id)) return { ok: false, motivo: 'Aún no has cumplido el encargo.' };
    if (mision.objetivo.tipo === 'objeto') quitarObjeto(partida, mision.objetivo.id, mision.objetivo.cantidad);
    const recompensa = mision.recompensa;
    partida.oro += recompensa.oro || 0;
    Object.entries(recompensa.objetos || {}).forEach(([objeto, cantidad]) => anadirObjeto(partida, objeto, cantidad));
    (recompensa.revela || []).forEach(lugar => conocer(partida, lugar));
    partida.misiones[id] = 'hecha';
    evento(partida, 'mision', { id, estado: 'hecha', titulo: mision.titulo });
    revisarLogros(partida);
    return { ok: true, texto: mision.gracias };
  }

  /* --- Eventos con tiradas --- */

  function empezarEvento(partida, id) {
    const definicion = EVENTOS[id];
    const etapa = definicion.fijo ? (partida.progreso[id] || 0) : 0;
    partida.escena = { tipo: 'evento', id, etapa, resultado: null };
    evento(partida, 'evento', { id, nombre: definicion.nombre });
  }

  function eventoActivo(partida) {
    return partida.escena && partida.escena.tipo === 'evento' ? partida.escena : null;
  }

  function opcionesEvento(partida) {
    const escena = eventoActivo(partida);
    if (!escena) return [];
    return EVENTOS[escena.id].etapas[escena.etapa].opciones.map((opcion, i) => {
      let disponible = true;
      const requisito = opcion.coste || opcion.requiere;
      if (requisito) {
        if (requisito.oro && partida.oro < requisito.oro) disponible = false;
        if (requisito.carne && partida.carne < requisito.carne) disponible = false;
      }
      return {
        i,
        texto: opcion.texto,
        est: opcion.est || null,
        desafio: opcion.desafio || null,
        peligro: Boolean(opcion.peligro),
        salir: Boolean(opcion.salir),
        disponible,
        probabilidad: opcion.est ? probabilidad(partida, opcion.est, opcion.desafio) : null,
        pista: opcion.est ? pistaProbabilidad(partida, opcion.est, opcion.desafio) : null
      };
    });
  }

  function aplicarEfectos(partida, efectos) {
    if (!efectos) return;
    if (efectos.oro) partida.oro = Math.max(0, partida.oro + efectos.oro);
    if (efectos.carne) partida.carne = Math.max(0, partida.carne + efectos.carne);
    if (efectos.energia) partida.energia = clamp(partida.energia + efectos.energia, 0, ENERGIA_MAX);
    if (efectos.vida) partida.vida = clamp(partida.vida + efectos.vida, 0, vidaMaxima(partida));
    Object.entries(efectos.objetos || {}).forEach(([id, cantidad]) => anadirObjeto(partida, id, cantidad));
    if (efectos.revela === 'cercano') {
      const ocultos = LUGARES.filter(lugar => !partida.conocidos.includes(lugar.id));
      ocultos.sort((a, b) => distancia(partida.x, partida.y, a.x, a.y) - distancia(partida.x, partida.y, b.x, b.y));
      if (ocultos.length) conocer(partida, ocultos[0].id);
    } else if (Array.isArray(efectos.revela)) {
      efectos.revela.forEach(id => conocer(partida, id));
    }
  }

  function elegirOpcion(partida, i) {
    const escena = eventoActivo(partida);
    if (!escena) return { ok: false, motivo: 'No hay ningún evento.' };
    if (escena.resultado) return { ok: false, motivo: 'Pulsa «Continuar».' };
    const definicion = EVENTOS[escena.id];
    const opcion = definicion.etapas[escena.etapa].opciones[i];
    const info = opcionesEvento(partida)[i];
    if (!opcion || !info.disponible) return { ok: false, motivo: 'No puedes elegir eso.' };
    if (opcion.salir) {
      partida.escena = null;
      evento(partida, 'salir');
      return { ok: true };
    }
    let tirada = null;
    let exito = true;
    if (opcion.coste) {
      aplicarEfectos(partida, { oro: -(opcion.coste.oro || 0), carne: -(opcion.coste.carne || 0) });
    }
    if (opcion.est) {
      tirada = tirar(partida, opcion.est, opcion.desafio);
      exito = tirada.exito;
      evento(partida, 'tirada', tirada);
    }
    const resultado = exito ? opcion.exito : opcion.fallo;
    let dano = 0;
    aplicarEfectos(partida, resultado);
    if (!exito && opcion.peligro) {
      dano = Math.min(partida.vida, opcion.desafio);
      partida.vida -= dano;
      evento(partida, 'herida', { dano });
    }
    let fin = false;
    if (exito && resultado.fin) {
      fin = true;
      if (!completado(partida, escena.id)) partida.completados.push(escena.id);
      delete partida.progreso[escena.id];
      evento(partida, 'completado', { id: escena.id, nombre: definicion.nombre });
    }
    const siguiente = exito && Number.isInteger(resultado.siguiente) ? resultado.siguiente : null;
    if (siguiente !== null && definicion.fijo) partida.progreso[escena.id] = siguiente;
    escena.resultado = { texto: resultado.texto, exito, tirada, dano, fin, siguiente };
    if (partida.vida <= 0) {
      evento(partida, 'derrota', { enemigo: definicion.nombre });
      morir(partida);
    }
    revisarLogros(partida);
    return { ok: true, exito };
  }

  function continuarEvento(partida) {
    const escena = eventoActivo(partida);
    if (!escena || !escena.resultado) return { ok: false, motivo: 'No hay nada que continuar.' };
    if (escena.resultado.siguiente !== null) {
      escena.etapa = escena.resultado.siguiente;
      escena.resultado = null;
    } else {
      partida.escena = null;
    }
    return { ok: true };
  }

  /* --- Entrenamiento con minijuegos --- */

  function empezarEntreno(partida, est) {
    if (!IDS_EST.includes(est)) return { ok: false, motivo: 'Estadística desconocida.' };
    const bloqueo = puedeActuar(partida);
    if (bloqueo) return { ok: false, motivo: bloqueo };
    if (partida.energia < COSTE_ENTRENO) return { ok: false, motivo: `Necesitas ${COSTE_ENTRENO} de energía: descansa un poco.` };
    partida.energia -= COSTE_ENTRENO;
    const semilla = Math.floor(azar(partida) * 4294967296);
    partida.entreno = { est, semilla, d: partida.est[est].v };
    avanzarHoras(partida, 1);
    const tipo = ESTADISTICAS.find(item => item.id === est).minijuego;
    evento(partida, 'entreno', { est, tipo });
    return { ok: true, tipo, d: partida.entreno.d, semilla };
  }

  function medallaDe(p) {
    if (p >= 0.9) return 'oro';
    if (p >= 0.7) return 'plata';
    if (p >= 0.4) return 'bronce';
    return null;
  }

  const puntosSesion = p => (p > 0 ? redondear1(0.5 + 2.5 * clamp(p, 0, 1)) : 0);

  function terminarEntreno(partida, est, actuacion) {
    if (!partida.entreno || partida.entreno.est !== est) return { ok: false, motivo: 'No estás entrenando eso.' };
    const p = clamp(Number.isFinite(actuacion) ? actuacion : 0, 0, 1);
    const puntos = puntosSesion(p);
    const medalla = medallaDe(p);
    const estado = partida.est[est];
    const vidaAntes = vidaMaxima(partida);
    estado.prog = redondear1(estado.prog + puntos);
    let subidas = 0;
    while (estado.prog >= puntosNecesarios(estado.v)) {
      estado.prog = redondear1(estado.prog - puntosNecesarios(estado.v));
      estado.v++;
      subidas++;
    }
    const orden = { bronce: 1, plata: 2, oro: 3 };
    if (medalla && (orden[medalla] > (orden[partida.medallas[est]] || 0))) partida.medallas[est] = medalla;
    partida.entreno = null;
    partida.cuenta.sesiones++;
    // Subir la Constitución alarga la barra de vida y suma esos puntos a la vida actual.
    partida.vida += vidaMaxima(partida) - vidaAntes;
    evento(partida, 'sesion', { est, p, puntos, medalla, subidas });
    if (subidas) evento(partida, 'nivel', { est, valor: estado.v, subidas, nivel: nivel(partida) });
    revisarLogros(partida);
    return { ok: true, puntos, medalla, subidas };
  }

  function abandonarEntreno(partida) {
    if (!partida.entreno) return { ok: false, motivo: 'No estás entrenando.' };
    partida.entreno = null;
    return { ok: true };
  }

  /*
   * Minijuegos: máquinas de estado sin DOM. crearMinijuego(tipo, d, semilla),
   * pasoMinijuego(mj, dt), accionMinijuego(mj, accion) y resultadoMinijuego(mj) → 0..1.
   * Las acciones son { tipo: 'pulsar' | 'soltar' | 'celda' | 'runa' | 'respuesta', i }.
   */
  const MJ = {};

  MJ.lenador = {
    crear(mj) {
      const d = mj.d;
      mj.troncos = 6;
      mj.tronco = 0;
      mj.velocidad = 0.8 + 0.12 * d;
      mj.ancho = Math.max(0.06, 0.22 - 0.012 * d);
      mj.notas = [];
      MJ.lenador.nuevoTronco(mj);
    },
    nuevoTronco(mj) {
      const mitad = mj.ancho / 2;
      mj.centro = 0.15 + mitad + azar(mj) * (0.7 - mj.ancho);
      mj.fase = azar(mj);
      mj.aguja = 0;
      mj.espera = 0;
      mj.reloj = 0;
    },
    paso(mj, dt) {
      if (mj.espera > 0) {
        mj.espera -= dt;
        if (mj.espera <= 0) {
          mj.tronco++;
          if (mj.tronco >= mj.troncos) mj.fin = true;
          else MJ.lenador.nuevoTronco(mj);
        }
        return;
      }
      mj.fase += dt * mj.velocidad;
      const f = mj.fase % 1;
      mj.aguja = 1 - Math.abs(2 * f - 1);
      mj.reloj += dt;
      if (mj.reloj > 4) MJ.lenador.anotar(mj, 0);
    },
    anotar(mj, nota) {
      mj.notas.push(nota);
      mj.puntos += nota;
      mj.ultimo = nota;
      mj.espera = 0.6;
    },
    accion(mj, accion) {
      if (accion.tipo !== 'pulsar' || mj.espera > 0) return;
      const distanciaCentro = Math.abs(mj.aguja - mj.centro);
      const mitad = mj.ancho / 2;
      let nota = 0;
      if (distanciaCentro <= mitad) nota = 1 - 0.4 * (distanciaCentro / mitad);
      else if (distanciaCentro <= mj.ancho) nota = 0.25;
      if (nota > 0) mj.correctas++;
      MJ.lenador.anotar(mj, nota);
    },
    resultado: mj => mj.puntos / mj.troncos
  };

  MJ.dianas = {
    crear(mj) {
      const d = mj.d;
      mj.duracion = 24;
      mj.celdas = new Array(9).fill(null);
      mj.vidaDiana = Math.max(0.45, 1.4 - 0.06 * d);
      mj.intervalo = Math.max(0.5, 1.05 - 0.03 * d);
      mj.senuelos = Math.min(0.45, 0.1 + 0.02 * d);
      mj.proxima = 0.6;
      mj.dianas = 0;
      mj.aciertos = 0;
      mj.errores = 0;
      mj.vacios = 0;
      mj.destellos = [];
    },
    paso(mj, dt) {
      mj.celdas.forEach((celda, i) => {
        if (!celda) return;
        celda.vida -= dt;
        if (celda.vida <= 0) mj.celdas[i] = null;
      });
      mj.destellos = mj.destellos.filter(destello => mj.t - destello.t < 0.35);
      mj.proxima -= dt;
      if (mj.proxima <= 0 && mj.t < mj.duracion - 0.6) {
        const libres = mj.celdas.map((celda, i) => (celda ? -1 : i)).filter(i => i >= 0);
        if (libres.length) {
          const i = libres[Math.floor(azar(mj) * libres.length)];
          const senuelo = azar(mj) < mj.senuelos;
          mj.celdas[i] = { tipo: senuelo ? 'senuelo' : 'diana', vida: mj.vidaDiana, max: mj.vidaDiana };
          if (!senuelo) mj.dianas++;
        }
        mj.proxima = mj.intervalo * (0.7 + 0.6 * azar(mj));
      }
      if (mj.t >= mj.duracion) mj.fin = true;
    },
    accion(mj, accion) {
      if (accion.tipo !== 'celda' || !(accion.i >= 0 && accion.i < 9)) return;
      const celda = mj.celdas[accion.i];
      let tipo = 'vacio';
      if (celda && celda.tipo === 'diana') {
        mj.aciertos++;
        mj.correctas++;
        tipo = 'acierto';
      } else if (celda) {
        mj.errores++;
        tipo = 'error';
      } else {
        mj.vacios++;
      }
      mj.celdas[accion.i] = null;
      mj.destellos.push({ i: accion.i, tipo, t: mj.t });
    },
    resultado: mj => clamp((mj.aciertos - 0.75 * mj.errores - 0.25 * mj.vacios) / Math.max(1, mj.dianas), 0, 1)
  };

  MJ.carrera = {
    crear(mj) {
      const d = mj.d;
      mj.pulsos = Math.min(40, 16 + 2 * d);
      mj.ventana = Math.max(0.09, 0.17 - 0.005 * d);
      mj.aliento = 5;
      mj.alientoMax = 5;
      const variacion = d >= 4 ? Math.min(0.35, 0.06 * (d - 3)) : 0;
      mj.tiempos = [];
      let t = 1.6;
      for (let i = 0; i < mj.pulsos; i++) {
        mj.tiempos.push(t);
        t += 0.75 * (1 + variacion * (azar(mj) * 2 - 1));
      }
      mj.siguiente = 0;
      mj.aciertos = 0;
      mj.fallos = 0;
      mj.marcas = [];
    },
    fallar(mj) {
      mj.fallos++;
      mj.aliento--;
      mj.marcas.push({ t: mj.t, tipo: 'fallo' });
      if (mj.aliento <= 0) mj.fin = true;
    },
    paso(mj, dt) {
      while (!mj.fin && mj.siguiente < mj.pulsos && mj.t > mj.tiempos[mj.siguiente] + mj.ventana) {
        mj.siguiente++;
        MJ.carrera.fallar(mj);
      }
      if (mj.siguiente >= mj.pulsos) mj.fin = true;
    },
    accion(mj, accion) {
      if (accion.tipo !== 'pulsar' || mj.siguiente >= mj.pulsos) return;
      if (Math.abs(mj.t - mj.tiempos[mj.siguiente]) <= mj.ventana) {
        mj.aciertos++;
        mj.correctas++;
        mj.siguiente++;
        mj.marcas.push({ t: mj.t, tipo: 'acierto' });
        if (mj.siguiente >= mj.pulsos) mj.fin = true;
      } else if (mj.tiempos[mj.siguiente] - mj.t < 0.45) {
        // Pulsar a destiempo, cerca de un pulso, cuenta como tropiezo.
        MJ.carrera.fallar(mj);
      }
    },
    resultado: mj => mj.aciertos / mj.pulsos
  };

  MJ.runas = {
    crear(mj) {
      const d = mj.d;
      mj.runas = Math.min(6, 3 + Math.floor(d / 3));
      mj.largo = Math.min(9, 3 + Math.floor(d / 2));
      mj.rondas = 4;
      mj.ronda = 0;
      mj.notas = [];
      MJ.runas.nuevaRonda(mj);
    },
    nuevaRonda(mj) {
      const largo = mj.largo + Math.floor(mj.ronda / 2);
      mj.secuencia = [];
      for (let i = 0; i < largo; i++) mj.secuencia.push(Math.floor(azar(mj) * mj.runas));
      mj.estado = 'mostrar';
      mj.mostrada = -1;
      mj.reloj = -0.5;
      mj.entrada = 0;
      mj.iluminada = -1;
    },
    paso(mj, dt) {
      mj.reloj += dt;
      if (mj.estado === 'mostrar') {
        const paso = 0.75;
        const n = Math.floor(mj.reloj / paso);
        const dentro = mj.reloj - n * paso;
        mj.iluminada = mj.reloj >= 0 && n < mj.secuencia.length && dentro < 0.55 ? mj.secuencia[n] : -1;
        if (n >= mj.secuencia.length) {
          mj.estado = 'repetir';
          mj.reloj = 0;
          mj.iluminada = -1;
        }
      } else if (mj.estado === 'repetir') {
        if (mj.reloj > 6) MJ.runas.cerrar(mj, mj.entrada / mj.secuencia.length, false);
      } else if (mj.estado === 'pausa' && mj.reloj > 0.9) {
        mj.ronda++;
        if (mj.ronda >= mj.rondas) mj.fin = true;
        else MJ.runas.nuevaRonda(mj);
      }
    },
    cerrar(mj, nota, completa) {
      mj.notas.push(nota);
      mj.puntos += nota;
      mj.estado = 'pausa';
      mj.completa = completa;
      mj.reloj = 0;
    },
    accion(mj, accion) {
      if (accion.tipo !== 'runa' || mj.estado !== 'repetir' || !(accion.i >= 0 && accion.i < mj.runas)) return;
      mj.reloj = 0;
      mj.pulsada = { i: accion.i, t: mj.t, bien: accion.i === mj.secuencia[mj.entrada] };
      if (mj.pulsada.bien) {
        mj.entrada++;
        mj.correctas++;
        if (mj.entrada >= mj.secuencia.length) MJ.runas.cerrar(mj, 1, true);
      } else {
        MJ.runas.cerrar(mj, mj.entrada / mj.secuencia.length, false);
      }
    },
    resultado: mj => mj.puntos / mj.rondas
  };

  MJ.meditacion = {
    crear(mj) {
      const d = mj.d;
      mj.duracion = 20;
      mj.y = 0.5;
      mj.vy = 0;
      mj.pulsado = false;
      mj.ancho = Math.max(0.12, 0.35 - 0.015 * d);
      mj.fuerza = 1 + 0.1 * d;
      mj.desfase = azar(mj) * Math.PI * 2;
      mj.centro = 0.5;
      mj.proxima = 1.5 + azar(mj);
      mj.calma = 0;
      mj.rafaga = 0;
    },
    paso(mj, dt) {
      const amplitud = Math.min(0.3, 0.12 + 0.015 * mj.d);
      mj.centro = 0.5 + amplitud * Math.sin(mj.t * 0.55 + mj.desfase) * Math.min(1, mj.t / 2);
      mj.vy += (mj.pulsado ? 1.5 : -1.5) * dt;
      mj.vy *= Math.max(0, 1 - 1.4 * dt);
      mj.proxima -= dt;
      if (mj.proxima <= 0) {
        const sentido = azar(mj) < 0.5 ? -1 : 1;
        mj.vy += sentido * (0.2 + 0.2 * azar(mj)) * mj.fuerza * 0.6;
        mj.rafaga = sentido;
        mj.proxima = 1.2 + 1.6 * azar(mj);
      } else if (mj.proxima < 1) {
        mj.rafaga = 0;
      }
      mj.y += mj.vy * dt;
      if (mj.y < 0 || mj.y > 1) {
        mj.y = clamp(mj.y, 0, 1);
        mj.vy = 0;
      }
      mj.dentro = Math.abs(mj.y - mj.centro) <= mj.ancho / 2;
      if (mj.dentro) mj.calma += dt;
      if (mj.t >= mj.duracion) mj.fin = true;
    },
    accion(mj, accion) {
      if (accion.tipo === 'pulsar') {
        if (!mj.pulsado) mj.correctas++;
        mj.pulsado = true;
      } else if (accion.tipo === 'soltar') {
        mj.pulsado = false;
      }
    },
    resultado: mj => clamp(mj.calma / (mj.duracion - 1.5), 0, 1)
  };

  MJ.charla = {
    crear(mj) {
      const d = mj.d;
      mj.rondas = 5;
      mj.ronda = 0;
      mj.tiempo = Math.max(4, 10 - 0.4 * d);
      mj.numPistas = Math.max(1, 3 - Math.floor(d / 4));
      mj.aciertos = 0;
      MJ.charla.nuevaRonda(mj);
    },
    nuevaRonda(mj) {
      const caracteres = Object.keys(CARACTERES);
      const elegido = caracteres[Math.floor(azar(mj) * caracteres.length)];
      const datosCaracter = CARACTERES[elegido];
      const una = lista => lista[Math.floor(azar(mj) * lista.length)];
      const pistas = [una(datosCaracter.frases), una(datosCaracter.gestos), una(datosCaracter.tonos)].slice(0, mj.numPistas);
      const otros = caracteres.filter(id => id !== elegido);
      const distractores = [];
      while (distractores.length < 2) {
        const id = otros[Math.floor(azar(mj) * otros.length)];
        if (!distractores.includes(id)) distractores.push(id);
      }
      const opciones = [{ texto: una(datosCaracter.respuestas), correcta: true }]
        .concat(distractores.map(id => ({ texto: una(CARACTERES[id].respuestas), correcta: false })));
      for (let i = opciones.length - 1; i > 0; i--) {
        const j = Math.floor(azar(mj) * (i + 1));
        [opciones[i], opciones[j]] = [opciones[j], opciones[i]];
      }
      mj.actual = { caracter: elegido, pistas, opciones };
      mj.estado = 'pregunta';
      mj.reloj = mj.tiempo;
      mj.elegida = -1;
    },
    paso(mj, dt) {
      mj.reloj -= dt;
      if (mj.estado === 'pregunta' && mj.reloj <= 0) {
        mj.estado = 'respuesta';
        mj.elegida = -1;
        mj.reloj = 1.4;
      } else if (mj.estado === 'respuesta' && mj.reloj <= 0) {
        mj.ronda++;
        if (mj.ronda >= mj.rondas) mj.fin = true;
        else MJ.charla.nuevaRonda(mj);
      }
    },
    accion(mj, accion) {
      if (accion.tipo !== 'respuesta' || mj.estado !== 'pregunta' || !mj.actual.opciones[accion.i]) return;
      mj.elegida = accion.i;
      if (mj.actual.opciones[accion.i].correcta) {
        mj.aciertos++;
        mj.correctas++;
      }
      mj.estado = 'respuesta';
      mj.reloj = 1.4;
    },
    resultado: mj => mj.aciertos / mj.rondas
  };

  function crearMinijuego(tipo, d, semilla) {
    if (!MJ[tipo]) throw new Error(`Minijuego desconocido: ${tipo}`);
    const mj = { tipo, d: Math.max(1, d | 0), rng: semilla | 0, t: 0, fin: false, puntos: 0, correctas: 0 };
    MJ[tipo].crear(mj);
    return mj;
  }

  function pasoMinijuego(mj, dt) {
    if (mj.fin) return;
    mj.t += dt;
    MJ[mj.tipo].paso(mj, dt);
  }

  function accionMinijuego(mj, accion) {
    if (mj.fin || !accion) return;
    MJ[mj.tipo].accion(mj, accion);
  }

  // Sin ninguna acción correcta la sesión no cuenta (no se sube sin jugar).
  function resultadoMinijuego(mj) {
    if (!mj.correctas) return 0;
    return clamp(MJ[mj.tipo].resultado(mj), 0, 1);
  }

  // Juega un minijuego entero con un jugador simulado (habilidad 0..1), para pruebas y para el bot.
  function jugarMinijuegoAuto(tipo, d, semilla, habilidad) {
    const mj = crearMinijuego(tipo, d, semilla);
    const ia = { rng: (semilla ^ 0x5bd1e995) | 0 };
    const dt = 1 / 60;
    const h = clamp(habilidad, 0, 1);
    let espera = 0;
    for (let frame = 0; frame < 60 * 120 && !mj.fin; frame++) {
      pasoMinijuego(mj, dt);
      if (mj.fin) break;
      espera -= dt;
      if (tipo === 'lenador') {
        const margen = (mj.ancho / 2) * (1.5 - h);
        if (mj.espera <= 0 && Math.abs(mj.aguja - mj.centro) < margen && azar(ia) < 0.15 + 0.6 * h) accionMinijuego(mj, { tipo: 'pulsar' });
      } else if (tipo === 'dianas') {
        mj.celdas.forEach((celda, i) => {
          if (celda && celda.tipo === 'diana' && celda.max - celda.vida > 0.45 - 0.25 * h && azar(ia) < 0.04 + 0.2 * h) accionMinijuego(mj, { tipo: 'celda', i });
          else if (celda && celda.tipo === 'senuelo' && azar(ia) < 0.02 * (1 - h)) accionMinijuego(mj, { tipo: 'celda', i });
        });
      } else if (tipo === 'carrera') {
        if (mj.siguiente < mj.pulsos && espera <= 0) {
          const objetivo = mj.tiempos[mj.siguiente] + (azar(ia) - 0.5) * mj.ventana * 4 * (1.1 - h);
          if (mj.t >= objetivo) {
            accionMinijuego(mj, { tipo: 'pulsar' });
            espera = 0.3;
          }
        }
      } else if (tipo === 'runas') {
        if (mj.estado === 'repetir' && espera <= 0) {
          const bien = azar(ia) < 0.8 + 0.2 * h;
          const runa = bien ? mj.secuencia[mj.entrada] : (mj.secuencia[mj.entrada] + 1) % mj.runas;
          accionMinijuego(mj, { tipo: 'runa', i: runa });
          espera = 0.4;
        }
      } else if (tipo === 'meditacion') {
        const prevision = mj.y + mj.vy * (0.2 + 0.4 * h);
        const quiero = prevision < mj.centro - (1 - h) * 0.08;
        if (quiero !== mj.pulsado && azar(ia) < 0.2 + 0.7 * h) accionMinijuego(mj, { tipo: quiero ? 'pulsar' : 'soltar' });
      } else if (tipo === 'charla') {
        if (mj.estado === 'pregunta' && mj.tiempo - mj.reloj > 1.5) {
          const correcta = mj.actual.opciones.findIndex(opcion => opcion.correcta);
          const i = azar(ia) < 0.4 + 0.6 * h ? correcta : (correcta + 1) % 3;
          accionMinijuego(mj, { tipo: 'respuesta', i });
        }
      }
    }
    return resultadoMinijuego(mj);
  }

  /* --- Logros --- */

  function desbloquear(partida, id) {
    if (!LOGROS[id] || partida.logros.includes(id)) return;
    partida.logros.push(id);
    evento(partida, 'logro', { id, nombre: LOGROS[id].nombre });
  }

  function revisarLogros(partida) {
    const n = nivel(partida);
    if (partida.cuenta.cazas > 0) desbloquear(partida, 'primera_caza');
    if (partida.cuenta.victorias > 0) desbloquear(partida, 'primera_victoria');
    if (Object.keys(JEFES).some(id => completado(partida, id))) desbloquear(partida, 'jefe');
    if (completado(partida, 'dragon')) desbloquear(partida, 'leyenda');
    if (n >= 20) desbloquear(partida, 'nivel_20');
    if (n >= 30) desbloquear(partida, 'nivel_30');
    if (n >= 40) desbloquear(partida, 'nivel_40');
    if (IDS_EST.every(est => partida.medallas[est] === 'oro')) desbloquear(partida, 'maestro');
    if (!partida.vistos.includes('0')) desbloquear(partida, 'cartografo');
    if (Object.keys(MISIONES).every(id => partida.misiones[id] === 'hecha')) desbloquear(partida, 'buen_vecino');
    if (partida.cuenta.amaneceres >= 10) desbloquear(partida, 'noctambulo');
    if (partida.oro >= 200) desbloquear(partida, 'rico');
  }

  /* --- Guardado --- */

  function serializar(partida) {
    const copia = Object.assign({}, partida);
    delete copia.eventos;
    return JSON.stringify(copia);
  }

  // Convierte partidas de versiones anteriores al formato actual (aún no hay ninguna).
  const MIGRACIONES = {};

  function migrar(datosGuardados) {
    let actual = datosGuardados;
    while (actual && actual.version !== VERSION) {
      const paso = MIGRACIONES[actual.version];
      if (!paso) return null;
      actual = paso(actual);
    }
    return actual;
  }

  const enteroEn = (valorLeido, min, max, defecto) => (Number.isFinite(valorLeido) ? clamp(Math.floor(valorLeido), min, max) : defecto);
  const esObjeto = valorLeido => valorLeido && typeof valorLeido === 'object' && !Array.isArray(valorLeido);

  // Valida y normaliza una partida guardada; devuelve null si no se puede usar.
  function cargar(texto) {
    let leido;
    try {
      leido = typeof texto === 'string' ? JSON.parse(texto) : texto;
    } catch (error) {
      return null;
    }
    if (!esObjeto(leido) || !Number.isInteger(leido.version)) return null;
    leido = migrar(leido);
    if (!esObjeto(leido) || !esObjeto(leido.est)) return null;
    const partida = nuevaPartida({ seed: enteroEn(leido.semilla, 0, 4294967295, 0), nombre: leido.nombre, clase: leido.clase, ahora: leido.creada });
    partida.rng = Number.isFinite(leido.rng) ? leido.rng | 0 : partida.rng;
    IDS_EST.forEach(id => {
      const est = leido.est[id];
      if (!esObjeto(est)) return;
      partida.est[id] = { v: enteroEn(est.v, 1, 999, partida.est[id].v), prog: Number.isFinite(est.prog) ? clamp(redondear1(est.prog), 0, 999) : 0 };
    });
    if (esObjeto(leido.inventario)) {
      partida.inventario = {};
      Object.entries(leido.inventario).forEach(([id, cantidad]) => {
        if (OBJETOS[id] && Number.isInteger(cantidad) && cantidad > 0) partida.inventario[id] = Math.min(cantidad, 9999);
      });
    }
    if (esObjeto(leido.equipo)) {
      RANURAS.forEach(ranura => {
        const id = leido.equipo[ranura];
        partida.equipo[ranura] = OBJETOS[id] && OBJETOS[id].tipo === ranura && partida.inventario[id] > 0 ? id : null;
      });
    }
    partida.x = enteroEn(leido.x, -RADIO, RADIO, 0);
    partida.y = enteroEn(leido.y, -RADIO, RADIO, 0);
    if (terrenoEn(partida.x, partida.y) === 'agua') {
      partida.x = 0;
      partida.y = 0;
    }
    partida.horas = enteroEn(leido.horas, 0, 1e9, INICIO.horas);
    partida.carne = enteroEn(leido.carne, 0, 1e6, 0);
    partida.oro = enteroEn(leido.oro, 0, 1e6, 0);
    partida.energia = enteroEn(leido.energia, 0, ENERGIA_MAX, ENERGIA_MAX);
    partida.vida = enteroEn(leido.vida, 0, vidaMaxima(partida), vidaMaxima(partida));
    if (typeof leido.vistos === 'string' && /^[01]+$/.test(leido.vistos) && leido.vistos.length === LADO * LADO) partida.vistos = leido.vistos;
    const listaIds = (lista, valido) => (Array.isArray(lista) ? lista.filter((id, i) => valido(id) && lista.indexOf(id) === i) : []);
    partida.conocidos = listaIds(leido.conocidos, id => Boolean(LUGAR_POR_ID[id]));
    if (!partida.conocidos.includes('castanal')) partida.conocidos.unshift('castanal');
    partida.completados = listaIds(leido.completados, id => Boolean(JEFES[id] || (EVENTOS[id] && EVENTOS[id].fijo)));
    partida.logros = listaIds(leido.logros, id => Boolean(LOGROS[id]));
    partida.progreso = {};
    if (esObjeto(leido.progreso)) {
      Object.entries(leido.progreso).forEach(([id, etapa]) => {
        if (EVENTOS[id] && EVENTOS[id].fijo && Number.isInteger(etapa) && etapa >= 0 && etapa < EVENTOS[id].etapas.length) partida.progreso[id] = etapa;
      });
    }
    partida.temas = {};
    if (esObjeto(leido.temas)) {
      Object.entries(leido.temas).forEach(([clave, estado]) => {
        if (estado === 'ok' || Number.isInteger(estado)) partida.temas[clave] = estado;
      });
    }
    partida.misiones = {};
    if (esObjeto(leido.misiones)) {
      Object.entries(leido.misiones).forEach(([id, estado]) => {
        if (MISIONES[id] && (estado === 'activa' || estado === 'hecha')) partida.misiones[id] = estado;
      });
    }
    partida.medallas = {};
    if (esObjeto(leido.medallas)) {
      Object.entries(leido.medallas).forEach(([id, medalla]) => {
        if (IDS_EST.includes(id) && ['bronce', 'plata', 'oro'].includes(medalla)) partida.medallas[id] = medalla;
      });
    }
    partida.tiendas = {};
    if (esObjeto(leido.tiendas)) {
      Object.entries(leido.tiendas).forEach(([id, tienda]) => {
        if (!TIENDAS[id] || !esObjeto(tienda) || !esObjeto(tienda.stock) || !Number.isInteger(tienda.dia)) return;
        const stock = {};
        Object.entries(tienda.stock).forEach(([objeto, cantidad]) => {
          if (OBJETOS[objeto] && Number.isInteger(cantidad) && cantidad > 0) stock[objeto] = Math.min(cantidad, 99);
        });
        partida.tiendas[id] = { dia: tienda.dia, stock };
      });
    }
    partida.ultimoPueblo = LUGAR_POR_ID[leido.ultimoPueblo] && LUGAR_POR_ID[leido.ultimoPueblo].tipo === 'pueblo' ? leido.ultimoPueblo : 'castanal';
    partida.fin = leido.fin === true;
    if (esObjeto(leido.cuenta)) {
      Object.keys(partida.cuenta).forEach(clave => {
        partida.cuenta[clave] = enteroEn(leido.cuenta[clave], 0, 1e9, 0);
      });
    }
    const descanso = leido.descanso;
    if (esObjeto(descanso) && [descanso.desde, descanso.vida0, descanso.energia0, descanso.horas0].every(Number.isFinite)) {
      partida.descanso = {
        desde: descanso.desde,
        vida0: clamp(Math.floor(descanso.vida0), 0, vidaMaxima(partida)),
        energia0: clamp(Math.floor(descanso.energia0), 0, ENERGIA_MAX),
        horas0: Math.floor(descanso.horas0)
      };
    }
    partida.escena = normalizarEscena(leido.escena, partida);
    // Un entrenamiento a medias no se recupera: la sesión se pierde.
    partida.entreno = null;
    partida.eventos = [];
    return partida;
  }

  // Última tirada de combate (solo sirve para dibujarla): se copian los campos conocidos.
  function normalizarTirada(tirada) {
    if (!esObjeto(tirada) || !['jugador', 'enemigo', 'huida'].includes(tirada.quien)) return null;
    const limpia = {};
    Object.keys(tirada).forEach(clave => {
      if (clave === 'quien') limpia.quien = tirada.quien;
      else if (['dadoAtaque', 'dadoDefensa', 'dadoDano', 'dano'].includes(clave)) limpia[clave] = enteroEn(tirada[clave], 0, 999, 0);
      else if (clave === 'acierto' || clave === 'critico') limpia[clave] = tirada[clave] === true;
      else if (clave === 'objeto' && OBJETOS[tirada.objeto]) limpia.objeto = tirada.objeto;
    });
    return limpia;
  }

  function normalizarEscena(escena, partida) {
    if (!esObjeto(escena)) return null;
    if (escena.tipo === 'pueblo') {
      const lugar = LUGAR_POR_ID[escena.id];
      return lugar && lugar.tipo === 'pueblo' && lugar.x === partida.x && lugar.y === partida.y ? { tipo: 'pueblo', id: escena.id } : null;
    }
    if (escena.tipo === 'evento') {
      const definicion = EVENTOS[escena.id];
      if (!definicion || !Number.isInteger(escena.etapa) || !definicion.etapas[escena.etapa]) return null;
      const resultado = esObjeto(escena.resultado) && typeof escena.resultado.texto === 'string' ? {
        texto: escena.resultado.texto,
        exito: escena.resultado.exito === true,
        tirada: esObjeto(escena.resultado.tirada) ? escena.resultado.tirada : null,
        dano: enteroEn(escena.resultado.dano, 0, 999, 0),
        fin: escena.resultado.fin === true,
        siguiente: Number.isInteger(escena.resultado.siguiente) && definicion.etapas[escena.resultado.siguiente] ? escena.resultado.siguiente : null
      } : null;
      return { tipo: 'evento', id: escena.id, etapa: escena.etapa, resultado };
    }
    if (escena.tipo === 'combate' && esObjeto(escena.enemigo)) {
      const e = escena.enemigo;
      if (!(ENEMIGOS[e.id] || JEFES[e.id])) return null;
      const stats = ['fue', 'des', 'con'].map(clave => enteroEn(e[clave], 0, 999, 0));
      const vidaMax = 6 + 4 * stats[2];
      return {
        tipo: 'combate',
        origen: ['caza', 'camino', 'jefe'].includes(escena.origen) ? escena.origen : 'camino',
        enemigo: {
          id: e.id, nombre: JEFES[e.id] ? JEFES[e.id].nombre : ENEMIGOS[e.id].nombre, nivel: enteroEn(e.nivel, 0, 999, 0),
          fue: stats[0], des: stats[1], con: stats[2], vida: enteroEn(e.vida, 1, vidaMax, vidaMax), vidaMax,
          jefe: Boolean(JEFES[e.id]), zona: enteroEn(e.zona, 0, 3, 0)
        },
        intentos: enteroEn(escena.intentos, 0, 99, 0),
        danoRecibido: enteroEn(escena.danoRecibido, 0, 1e6, 0),
        ronda: enteroEn(escena.ronda, 0, 1e6, 0),
        ultimo: normalizarTirada(escena.ultimo),
        ultimoEnemigo: normalizarTirada(escena.ultimoEnemigo)
      };
    }
    return null;
  }

  /* --- Bot: juega solo (para verificar y para la demostración del menú) --- */

  function caminoHacia(partida, tx, ty) {
    if (partida.x === tx && partida.y === ty) return null;
    const previo = new Int32Array(LADO * LADO).fill(-1);
    const inicio = indice(partida.x, partida.y);
    previo[inicio] = inicio;
    const cola = [[partida.x, partida.y]];
    const destino = indice(tx, ty);
    const nombres = Object.keys(DIRECCIONES);
    while (cola.length) {
      const [x, y] = cola.shift();
      if (indice(x, y) === destino) break;
      for (const nombre of nombres) {
        const [dx, dy] = DIRECCIONES[nombre];
        const nx = x + dx;
        const ny = y + dy;
        if (!dentroMapa(nx, ny) || terrenoEn(nx, ny) === 'agua' || previo[indice(nx, ny)] !== -1) continue;
        previo[indice(nx, ny)] = indice(x, y);
        cola.push([nx, ny]);
      }
    }
    if (previo[destino] === -1) return null;
    let actual = destino;
    while (previo[actual] !== inicio) actual = previo[actual];
    const nx = (actual % LADO) - RADIO;
    const ny = Math.floor(actual / LADO) - RADIO;
    return nombres.find(nombre => DIRECCIONES[nombre][0] === nx - partida.x && DIRECCIONES[nombre][1] === ny - partida.y);
  }

  function crearBot(semilla, habilidad = 0.7) {
    return { rng: (semilla ^ 0x2c1b3c6d) | 0, habilidad, visita: null, objetivo: null };
  }

  const poderCombate = partida => total(partida, 'fue') + total(partida, 'des') + total(partida, 'con');

  function objetivoBot(partida, bot) {
    const candidatos = [];
    LUGARES.forEach(lugar => {
      if (!partida.conocidos.includes(lugar.id)) return;
      if (lugar.tipo === 'jefe' && !completado(partida, lugar.id)) {
        const jefe = JEFES[lugar.id];
        if (poderCombate(partida) >= jefe.fue + jefe.des + jefe.con + 1) candidatos.push(lugar);
      } else if (lugar.tipo === 'evento' && !completado(partida, lugar.id)) {
        const etapa = EVENTOS[lugar.id].etapas[partida.progreso[lugar.id] || 0];
        if (etapa.opciones.some(op => op.est && probabilidad(partida, op.est, op.desafio) >= 0.5)) candidatos.push(lugar);
      } else if (lugar.tipo === 'pueblo') {
        const ultima = bot.visitas && bot.visitas[lugar.id];
        if (ultima === undefined || partida.horas - ultima > 72) candidatos.push(lugar);
      }
    });
    candidatos.sort((a, b) => distancia(partida.x, partida.y, a.x, a.y) - distancia(partida.x, partida.y, b.x, b.y));
    if (candidatos.length && azar(bot) < 0.75) return candidatos[0];
    // Explorar: la casilla sin ver más cercana.
    let mejor = null;
    for (let y = -RADIO; y <= RADIO; y++) {
      for (let x = -RADIO; x <= RADIO; x++) {
        if (visto(partida, x, y) || terrenoEn(x, y) === 'agua') continue;
        const d = distancia(partida.x, partida.y, x, y) + azar(bot) * 3;
        if (!mejor || d < mejor.d) mejor = { x, y, d };
      }
    }
    return mejor || candidatos[0] || LUGAR_POR_ID.castanal;
  }

  function botPueblo(partida, bot) {
    const pueblo = puebloActual(partida);
    const pnjs = pnjsDe(pueblo);
    for (const pnjId of pnjs) {
      const mision = PNJ[pnjId].mision;
      if (mision && estadoMision(partida, mision) === 'activa' && misionCumplida(partida, mision)) return ['entregar', entregarMision(partida, mision)];
      if (mision && !estadoMision(partida, mision)) return ['aceptar', aceptarMision(partida, mision)];
      for (const tema of PNJ[pnjId].temas) {
        const estado = partida.temas[`${pnjId}.${tema.id}`];
        if (estado !== 'ok' && estado !== dia(partida)) return ['hablar', hablar(partida, pnjId, tema.id)];
      }
    }
    if ((partida.vida < vidaMaxima(partida) * 0.7 || partida.energia < 40) && partida.oro >= POSADA.precio) return ['dormir', dormir(partida)];
    for (const pnjId of pnjs) {
      const pnj = PNJ[pnjId];
      if (!pnj.tienda) continue;
      const stock = existencias(partida, pnj.tienda);
      for (const id of Object.keys(partida.inventario)) {
        const objeto = OBJETOS[id];
        const necesario = Object.keys(MISIONES).some(m => partida.misiones[m] === 'activa' && MISIONES[m].objetivo.id === id);
        if (objeto.tipo === 'material' && !necesario) return ['vender', vender(partida, id, partida.inventario[id])];
      }
      // Mejora de equipo asequible.
      for (const id of Object.keys(stock)) {
        const objeto = OBJETOS[id];
        if (!RANURAS.includes(objeto.tipo)) continue;
        const actual = partida.equipo[objeto.tipo];
        const valorActual = actual ? OBJETOS[actual].bono : 0;
        if (objeto.bono > valorActual && (objeto.est === 'fue' || objeto.est === 'con' || objeto.est === 'des' || !actual) && partida.oro >= precioCompra(partida, id) + 8) {
          const resultado = comprar(partida, pnjId, id, 1);
          if (resultado.ok) equipar(partida, id);
          return ['comprar', resultado];
        }
      }
      if (partida.carne < 12 && stock.carne_seca && partida.oro >= precioCompra(partida, 'carne_seca') + 4) return ['comprar', comprar(partida, pnjId, 'carne_seca', 1)];
      const cura = ['pocion_salud', 'queso', 'pan'].find(id => stock[id] && partida.oro >= precioCompra(partida, id) + 10);
      if (cura && Object.keys(partida.inventario).filter(id => OBJETOS[id].cura).length < 3) return ['comprar', comprar(partida, pnjId, cura, 1)];
    }
    bot.visitas = bot.visitas || {};
    bot.visitas[pueblo] = partida.horas;
    return ['salir', salirPueblo(partida)];
  }

  // Hace una acción y devuelve [nombre, resultado]. reloj.ahora avanza con el tiempo simulado.
  function pasoBot(partida, bot, reloj) {
    reloj.ahora += 3000;
    actualizar(partida, reloj.ahora);
    const escena = partida.escena;
    if (escena && escena.tipo === 'combate') {
      const vidaMax = vidaMaxima(partida);
      const curas = Object.keys(partida.inventario).filter(id => OBJETOS[id].cura);
      if (partida.vida < vidaMax * 0.35 && curas.length) return ['usar', usar(partida, curas[0])];
      if (partida.inventario.cuchillo && escena.enemigo.vida <= OBJETOS.cuchillo.dano) return ['lanzar', usar(partida, 'cuchillo')];
      if (partida.vida < vidaMax * 0.3 && probabilidadHuida(partida) > 0.4) return ['huir', huir(partida)];
      return ['atacar', atacar(partida)];
    }
    if (escena && escena.tipo === 'evento') {
      if (escena.resultado) return ['continuar', continuarEvento(partida)];
      const opciones = opcionesEvento(partida).filter(op => op.disponible);
      const tiradas = opciones.filter(op => op.est && (!op.peligro || partida.vida > op.desafio + 2));
      tiradas.sort((a, b) => b.probabilidad - a.probabilidad);
      let elegida = tiradas[0] && tiradas[0].probabilidad >= 0.5 ? tiradas[0] : null;
      if (!elegida) elegida = opciones.find(op => !op.est && !op.salir && partida.oro > 40) || opciones.find(op => op.salir) || opciones[0];
      return ['opcion', elegirOpcion(partida, elegida.i)];
    }
    if (escena && escena.tipo === 'pueblo') return botPueblo(partida, bot);
    if (partida.descanso) {
      reloj.ahora += 20000;
      actualizar(partida, reloj.ahora);
      if (partida.descanso && partida.vida >= vidaMaxima(partida) && partida.energia >= 60) return ['levantarse', levantarse(partida, reloj.ahora)];
      return ['esperar', { ok: true }];
    }
    const lugar = lugarEn(partida.x, partida.y);
    if (partida.vida < vidaMaxima(partida) * 0.5) {
      const cura = Object.keys(partida.inventario).find(id => OBJETOS[id].cura);
      if (cura) return ['usar', usar(partida, cura)];
      return ['descansar', descansar(partida, reloj.ahora)];
    }
    if (partida.energia >= COSTE_ENTRENO + 10 && azar(bot) < 0.55) {
      const pesos = IDS_EST.map(id => [id, (['fue', 'des', 'con'].includes(id) ? 2 : 1) / partida.est[id].v]);
      const est = elegirPeso(bot, pesos);
      const inicio = empezarEntreno(partida, est);
      if (!inicio.ok) return ['entrenar', inicio];
      reloj.ahora += 25000;
      const p = jugarMinijuegoAuto(inicio.tipo, inicio.d, inicio.semilla, bot.habilidad);
      return ['entrenar', terminarEntreno(partida, est, p)];
    }
    // Sin carne: se come lo que haya, se caza o, sin energía, se descansa.
    const buscarComida = () => {
      if (partida.inventario.carne_seca) return ['usar', usar(partida, 'carne_seca')];
      if (partida.energia >= COSTE_CAZA) return ['cazar', cazar(partida)];
      return ['descansar', descansar(partida, reloj.ahora)];
    };
    if (partida.carne < 3) return buscarComida();
    if (lugar && (lugar.tipo === 'pueblo' || !completado(partida, lugar.id)) && bot.objetivo && bot.objetivo.x === lugar.x && bot.objetivo.y === lugar.y) {
      bot.objetivo = null;
      if (lugar.tipo === 'pueblo') {
        bot.visitas = bot.visitas || {};
        bot.visitas[lugar.id] = partida.horas;
      }
      return ['entrar', entrar(partida)];
    }
    if (!bot.objetivo || (bot.objetivo.x === partida.x && bot.objetivo.y === partida.y) || azar(bot) < 0.03) {
      const objetivo = objetivoBot(partida, bot);
      bot.objetivo = { x: objetivo.x, y: objetivo.y };
    }
    const direccion = caminoHacia(partida, bot.objetivo.x, bot.objetivo.y);
    if (!direccion) {
      bot.objetivo = null;
      return buscarComida();
    }
    if (partida.carne < TERRENOS[terrenoEn(partida.x + DIRECCIONES[direccion][0], partida.y + DIRECCIONES[direccion][1])].coste) {
      return buscarComida();
    }
    return ['mover', mover(partida, direccion)];
  }

  return {
    VERSION, ENERGIA_MAX, COSTE_ENTRENO, COSTE_CAZA, RADIO, LADO, TERRENOS, DIRECCIONES, datos,
    clamp, createRandom, distancia, terrenoEn, lugarEn, zona, visto, completado, esDeNoche, hora, dia,
    nuevaPartida, actualizar, descansar, levantarse, tiempoRecuperacion,
    valor, total, nivel, vidaMaxima, puntosNecesarios, bonoEquipo, cercania,
    mover, cazar, entrar, salirPueblo, pnjsDe, existencias, comprar, vender, dormir, hablar,
    estadoMision, misionCumplida, aceptarMision, entregarMision,
    atacar, huir, usar, equipar, desequipar, probabilidadHuida, precioCompra, precioVenta,
    opcionesEvento, elegirOpcion, continuarEvento, probabilidad, pistaProbabilidad,
    empezarEntreno, terminarEntreno, abandonarEntreno, puntosSesion, medallaDe,
    crearMinijuego, pasoMinijuego, accionMinijuego, resultadoMinijuego, jugarMinijuegoAuto,
    serializar, cargar, migrar, crearBot, pasoBot, caminoHacia
  };
});
