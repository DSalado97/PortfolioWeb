/**
 * RPG: controlador de la página. Une el núcleo, el dibujo y el sonido con la interfaz:
 * menú y creación del personaje, pestañas (Personaje, Mapa, Inventario), escenas
 * (combate, evento, pueblo y entrenamiento), teclado, ratón, táctil y guardado.
 * Lo usan la página del proyecto y la versión descargable.
 */
(function () {
  'use strict';

  const SAVE_KEY = 'rpg-partida';
  const MUTED_KEY = 'rpg-silencio';
  const MOVE_KEYS = {
    ArrowUp: 'norte', KeyW: 'norte', ArrowDown: 'sur', KeyS: 'sur',
    ArrowLeft: 'oeste', KeyA: 'oeste', ArrowRight: 'este', KeyD: 'este'
  };
  const DIANA_KEYS = {
    Numpad7: 0, Numpad8: 1, Numpad9: 2, Numpad4: 3, Numpad5: 4, Numpad6: 5, Numpad1: 6, Numpad2: 7, Numpad3: 8,
    KeyQ: 0, KeyW: 1, KeyE: 2, KeyA: 3, KeyS: 4, KeyD: 5, KeyZ: 6, KeyX: 7, KeyC: 8
  };
  const NOMBRES_RUNAS = ['rombo', 'triángulo', 'círculo', 'cuadrado', 'estrella', 'cruz'];
  const TIPOS_FILTRO = [
    ['todo', 'Todo'], ['consumible', 'Consumibles'], ['arma', 'Armas'],
    ['armadura', 'Armaduras'], ['accesorio', 'Accesorios'], ['material', 'Materiales']
  ];
  const RANURA_NOMBRE = { arma: 'Arma', armadura: 'Armadura', accesorio: 'Accesorio' };
  const MEDALLA_NOMBRE = { oro: 'Oro', plata: 'Plata', bronce: 'Bronce' };

  function initRpg() {
    const stage = document.getElementById('rpg-game');
    if (!stage || !window.RpgCore || !window.RpgRender || !window.RpgAudio) return;

    const core = window.RpgCore;
    const D = core.datos;
    const EST = Object.fromEntries(D.ESTADISTICAS.map(est => [est.id, est]));
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const coarsePointerQuery = window.matchMedia('(pointer: coarse)');
    const find = id => document.getElementById(id);

    const canvas = find('rpg-canvas');
    const overlay = find('rpg-overlay');
    const panel = find('rpg-panel');
    const panelTitle = find('rpg-panel-title');
    const panelBody = find('rpg-panel-body');
    const panelActions = find('rpg-panel-actions');
    const pauseButton = find('rpg-pause');
    const soundButton = find('rpg-sound');
    const fullscreenButton = find('rpg-fullscreen');
    const toast = find('rpg-toast');
    const escenaBox = find('rpg-escena');
    const tablist = stage.querySelector('.rpg-tabs');
    const tabs = {
      personaje: [find('rpg-tab-personaje'), find('rpg-panel-personaje')],
      mapa: [find('rpg-tab-mapa'), find('rpg-panel-mapa')],
      inventario: [find('rpg-tab-inventario'), find('rpg-panel-inventario')]
    };
    const hud = {
      vida: find('rpg-vida'), vidaBar: find('rpg-vida-bar'), energia: find('rpg-energia'), energiaBar: find('rpg-energia-bar'),
      nivel: find('rpg-nivel'), carne: find('rpg-carne'), oro: find('rpg-oro'), dia: find('rpg-dia')
    };

    const renderer = window.RpgRender.createRenderer(canvas, { reducedMotion: () => reducedMotionQuery.matches });
    const audio = window.RpgAudio.createAudio();

    // Estados: menu (panel inicial), jugando y pausa (menú abierto).
    let state = 'menu';
    let partida = null;
    let demo = null;
    let tab = 'mapa';
    let filtro = 'todo';
    let entreno = null;
    let pueblo = { pnj: null, tienda: 'comprar', dialogo: null };
    let bolsa = false;
    let aviso = null;
    let ruta = null;
    let hover = null;
    let ultimoMovimiento = 0;
    let ultimaEscena = '';
    let muted = readMuted();
    let toastTimer = 0;
    let frameRequest = 0;
    let lastFrame = 0;
    let stageVisible = true;
    let lastFullscreenChange = -1000;
    let ultimoGuardado = 0;
    let claveOverlay = '';
    let cuentaMinijuego = null;

    /* --- Utilidades de interfaz --- */

    function h(tag, attrs, ...children) {
      const el = document.createElement(tag);
      Object.entries(attrs || {}).forEach(([key, value]) => {
        if (value === null || value === undefined || value === false) return;
        if (key === 'class') el.className = value;
        else if (key === 'text') el.textContent = value;
        else if (key === 'on') Object.entries(value).forEach(([type, fn]) => el.addEventListener(type, fn));
        else if (key === 'foco') el.dataset.foco = value;
        else el.setAttribute(key, value === true ? '' : value);
      });
      children.flat().forEach(child => {
        if (child === null || child === undefined || child === false) return;
        el.append(child instanceof Node ? child : String(child));
      });
      return el;
    }

    function boton(texto, fn, { foco, clase = 'rpg-button', etiqueta, titulo, apagado, extra } = {}) {
      return h('button', {
        type: 'button', class: clase + (apagado ? ' is-off' : ''), foco, 'aria-label': etiqueta, title: titulo,
        'aria-disabled': apagado ? 'true' : null, on: { click: fn }
      }, texto, extra);
    }

    function formatTime(seconds) {
      const total = Math.max(0, Math.ceil(seconds));
      return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
    }

    function showToast(message, seconds = 3.5) {
      if (!message) return;
      toast.textContent = message;
      toast.classList.add('is-visible');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('is-visible'), seconds * 1000);
    }

    const nombreEst = id => EST[id].nombre;
    const numero = n => n.toLocaleString('es-ES');
    const puntosTexto = n => `${numero(n)} ${n === 1 ? 'punto' : 'puntos'}`;
    const horaTexto = p => `${String(core.hora(p)).padStart(2, '0')}:00`;

    /* --- Sonido --- */

    function readMuted() {
      try {
        return localStorage.getItem(MUTED_KEY) === '1';
      } catch (error) {
        return false;
      }
    }

    function applyMuted() {
      const label = muted ? 'Activar sonido' : 'Silenciar';
      stage.classList.toggle('is-muted', muted);
      soundButton.setAttribute('aria-label', label);
      soundButton.title = `${label} (M)`;
      audio.setMuted(muted);
    }

    function toggleMuted() {
      muted = !muted;
      try {
        localStorage.setItem(MUTED_KEY, muted ? '1' : '0');
      } catch (error) {
        // Sin almacenamiento: la preferencia dura solo esta visita.
      }
      applyMuted();
      showToast(muted ? 'Sonido desactivado' : 'Sonido activado', 1.6);
    }

    /* --- Guardado --- */

    function guardar() {
      if (!partida) return;
      ultimoGuardado = Date.now();
      try {
        localStorage.setItem(SAVE_KEY, core.serializar(partida));
      } catch (error) {
        // Sin almacenamiento: la partida dura solo esta visita.
      }
    }

    function leerPartida() {
      try {
        const texto = localStorage.getItem(SAVE_KEY);
        if (!texto) return { partida: null, error: false };
        const cargada = core.cargar(texto);
        return { partida: cargada, error: !cargada };
      } catch (error) {
        return { partida: null, error: false };
      }
    }

    function borrarPartida() {
      try {
        localStorage.removeItem(SAVE_KEY);
      } catch (error) {
        // Nada que borrar.
      }
    }

    /* --- Acciones del juego --- */

    function hacer(fn, ...args) {
      if (!partida || state !== 'jugando') return { ok: false };
      audio.unlock();
      const resultado = fn(partida, ...args);
      if (resultado && resultado.ok === false && resultado.motivo) {
        showToast(resultado.motivo, 2.8);
        audio.play('error');
      }
      procesarEventos();
      guardar();
      renderUI();
      return resultado || { ok: true };
    }

    function mover(direccion) {
      const ahora = performance.now();
      if (ahora - ultimoMovimiento < 120) return { ok: false };
      ultimoMovimiento = ahora;
      return hacer(core.mover, direccion);
    }

    function alternarDescanso() {
      if (partida.descanso) return hacer(core.levantarse, Date.now());
      return hacer(core.descansar, Date.now());
    }

    // Avisos del núcleo: sonido, efectos en el lienzo, mensajes y resúmenes.
    function procesarEventos(silencio) {
      const fuente = silencio ? demo : partida;
      if (!fuente) return;
      const mensajes = [];
      const sonar = (nombre, opciones) => {
        if (!silencio) audio.play(nombre, opciones);
      };
      for (const ev of fuente.eventos) {
        switch (ev.tipo) {
          case 'paso':
            sonar('paso', { terreno: ev.terreno });
            break;
          case 'llegada':
            mensajes.push(ev.clase !== 'pueblo' && core.completado(fuente, ev.id)
              ? `${ev.nombre}: aquí ya no queda nada.`
              : `Has llegado a ${ev.nombre}. Pulsa E o «Entrar».`);
            break;
          case 'revelado':
            mensajes.push(`Nuevo lugar en el mapa: ${ev.nombre}.`);
            sonar('evento');
            break;
          case 'combate':
            mensajes.push(ev.jefe ? `¡${ev.enemigo} te espera!` : `¡Un ${ev.enemigo.toLowerCase()} te ataca!`);
            sonar('combate');
            bolsa = false;
            break;
          case 'caza':
            mensajes.push(`Consigues ${ev.carne} de carne.`);
            sonar('clic');
            break;
          case 'golpe': {
            renderer.efecto({ tipo: 'dados', a: ev.dadoAtaque, b: ev.dadoDefensa });
            const objetivo = ev.quien === 'jugador' ? 'enemigo' : 'jugador';
            if (ev.acierto) {
              renderer.efecto({ tipo: 'texto', quien: objetivo, texto: ev.critico ? `¡-${ev.dano}!` : `-${ev.dano}`, color: ev.critico ? '#f2c14e' : '#ff8a7a', grande: ev.critico, golpe: true });
              sonar('golpe', { critico: ev.critico });
            } else {
              renderer.efecto({ tipo: 'texto', quien: objetivo, texto: 'Falla', color: '#c8bda6' });
              sonar('fallo');
            }
            mensajes.push(ev.quien === 'jugador'
              ? (ev.acierto ? `Golpeas: ${ev.dano} de daño${ev.critico ? ' (crítico)' : ''}.` : 'Fallas el golpe.')
              : (ev.acierto ? `${ev.nombre} te hace ${ev.dano} de daño.` : `${ev.nombre} falla.`));
            break;
          }
          case 'lanzar':
            renderer.efecto({ tipo: 'texto', quien: 'enemigo', texto: `-${ev.dano}`, color: '#ff8a7a', golpe: true });
            mensajes.push(`Lanzas ${ev.objeto.toLowerCase()}: ${ev.dano} de daño.`);
            sonar('golpe', {});
            break;
          case 'huida':
            renderer.efecto({ tipo: 'dados', a: ev.dadoJugador, b: ev.dadoEnemigo });
            mensajes.push(ev.exito ? 'Consigues huir.' : 'No consigues huir.');
            sonar(ev.exito ? 'paso' : 'error', { terreno: 'prado' });
            break;
          case 'victoria':
            aviso = avisoVictoria(ev);
            sonar('victoria');
            if (ev.botin.oro) setTimeout(() => sonar('monedas'), 350);
            break;
          case 'derrota':
            sonar('derrota');
            break;
          case 'muerte':
            aviso = {
              titulo: 'Has caído',
              texto: `Despiertas en ${ev.pueblo} con la mitad de la vida.${ev.est ? ` Pierdes 1 punto de ${nombreEst(ev.est)}.` : ''} Descansa (R) o duerme en la posada antes de volver a salir.`,
              lineas: []
            };
            break;
          case 'fin':
            aviso = {
              titulo: '¡Leyenda de Castanal!',
              texto: 'Has vencido al Dragón de Ceniza. La comarca cantará tu nombre durante generaciones. Puedes seguir jugando: aún quedan misiones, logros y rincones por descubrir.',
              lineas: aviso ? aviso.lineas : [],
              final: true
            };
            break;
          case 'tirada':
            renderer.efecto({ tipo: 'dados', a: ev.dado, b: 0 });
            sonar('dados');
            break;
          case 'herida':
            mensajes.push(`Pierdes ${ev.dano} de vida.`);
            sonar('golpe', {});
            break;
          case 'completado':
            mensajes.push(`Completado: ${ev.nombre}.`);
            break;
          case 'nivel':
            mensajes.push(`¡${nombreEst(ev.est)} sube a ${ev.valor}! Nivel ${ev.nivel}.`);
            sonar('nivel');
            break;
          case 'logro':
            mensajes.push(`Logro: ${ev.nombre}.`);
            setTimeout(() => sonar('logro'), 500);
            break;
          case 'mision':
            mensajes.push(ev.estado === 'activa' ? `Nueva misión: ${ev.titulo}.` : `Misión cumplida: ${ev.titulo}.`);
            if (ev.estado === 'hecha') sonar('monedas');
            break;
          case 'amanecer':
            mensajes.push(`Amanece. Día ${core.dia(fuente)}.`);
            break;
          case 'anochecer':
            mensajes.push('Cae la noche: hay más encuentros y ves menos.');
            break;
          case 'recuperado':
            mensajes.push('Te has recuperado del todo.');
            sonar('logro');
            break;
          case 'descanso':
            mensajes.push('Descansas. La vida y la energía se recuperan con el tiempo, aunque cierres la página.');
            break;
          case 'levantarse':
            mensajes.push('Te pones en marcha.');
            break;
          case 'compra':
            mensajes.push(`Compras ${ev.objeto.toLowerCase()} por ${ev.precio} de oro.`);
            sonar('monedas');
            break;
          case 'venta':
            mensajes.push(`Vendes por ${ev.precio} de oro.`);
            sonar('monedas');
            break;
          case 'usar':
            mensajes.push(`${ev.objeto}: ${ev.texto}.`);
            sonar('clic');
            break;
          case 'equipar':
            sonar('clic');
            break;
          case 'posada':
            mensajes.push('Duermes en la posada y amaneces como nuevo.');
            sonar('logro');
            break;
          case 'evento':
            sonar('evento');
            break;
          default:
            break;
        }
      }
      fuente.eventos.length = 0;
      if (!silencio && mensajes.length) showToast(mensajes.slice(-3).join(' '), 3.8);
    }

    function avisoVictoria(ev) {
      const lineas = [];
      if (ev.botin.oro) lineas.push(`${ev.botin.oro} de oro`);
      if (ev.botin.carne) lineas.push(`${ev.botin.carne} de carne`);
      Object.entries(ev.botin.objetos).forEach(([id, cantidad]) => lineas.push(`${D.OBJETOS[id].nombre}${cantidad > 1 ? ` ×${cantidad}` : ''}`));
      return {
        titulo: ev.jefe ? `¡Has vencido a ${ev.enemigo}!` : '¡Victoria!',
        texto: `${ev.jefe ? '' : `Derrotas al ${ev.enemigo.toLowerCase()}. `}${ev.intacto ? 'Ni un rasguño. ' : ''}${lineas.length ? 'Consigues:' : ''}`,
        lineas
      };
    }

    /* --- HUD --- */

    function actualizarHud() {
      const p = partida || demo;
      if (!p) return;
      const vidaMax = core.vidaMaxima(p);
      hud.vida.textContent = `${p.vida}/${vidaMax}`;
      hud.vidaBar.style.width = `${Math.round(100 * p.vida / vidaMax)}%`;
      hud.energia.textContent = `${p.energia}`;
      hud.energiaBar.style.width = `${p.energia}%`;
      hud.nivel.textContent = String(core.nivel(p));
      hud.carne.textContent = String(p.carne);
      hud.oro.textContent = String(p.oro);
      hud.dia.textContent = `${core.dia(p)} · ${horaTexto(p)}${core.esDeNoche(p) ? ' ☾' : ''}`;
    }

    /* --- Pestañas --- */

    function setTab(nombre, enfocar) {
      tab = nombre;
      Object.entries(tabs).forEach(([id, [boton_, panel_]]) => {
        const activa = id === nombre;
        boton_.setAttribute('aria-selected', activa ? 'true' : 'false');
        boton_.tabIndex = activa ? 0 : -1;
        panel_.hidden = !activa;
      });
      renderUI();
      if (enfocar) tabs[nombre][0].focus({ preventScroll: true });
    }

    function renderPersonaje(box) {
      const p = partida;
      const clase = D.CLASES[p.clase];
      box.append(h('h3', { class: 'rpg-h' }, `${p.nombre}`), h('p', { class: 'rpg-sub' }, `${clase.nombre} · nivel ${core.nivel(p)}`));
      if (p.descanso) {
        const falta = core.tiempoRecuperacion(p);
        box.append(h('div', { class: 'rpg-card rpg-rest' },
          h('p', { 'data-reloj': 'descanso' }, `Descansando… recuperado del todo en ${formatTime(falta)}.`),
          boton('Levantarse (R)', alternarDescanso, { foco: 'descanso' })));
      } else {
        box.append(h('div', { class: 'rpg-card rpg-rest' },
          h('p', null, `Vida ${p.vida}/${core.vidaMaxima(p)} · Energía ${p.energia}/${core.ENERGIA_MAX}`),
          boton('Descansar (R)', alternarDescanso, { foco: 'descanso' })));
      }
      const lista = h('ul', { class: 'rpg-stats' });
      D.ESTADISTICAS.forEach(est => {
        const e = p.est[est.id];
        const bono = core.bonoEquipo(p, est.id);
        const necesario = core.puntosNecesarios(e.v);
        const medalla = p.medallas[est.id];
        const minijuego = D.MINIJUEGOS[est.minijuego].nombre;
        lista.append(h('li', { class: 'rpg-stat' },
          h('div', { class: 'rpg-stat-top' },
            h('span', { class: 'rpg-stat-name' }, est.nombre),
            h('span', { class: 'rpg-stat-value' }, `${e.v}${bono ? ` (+${bono})` : ''}`),
            medalla ? h('span', { class: `rpg-medal is-${medalla}`, title: `Mejor medalla: ${MEDALLA_NOMBRE[medalla]}` }, MEDALLA_NOMBRE[medalla]) : null),
          h('div', { class: 'rpg-progress', role: 'progressbar', 'aria-label': `Progreso de ${est.nombre}`, 'aria-valuemin': '0', 'aria-valuemax': String(necesario), 'aria-valuenow': String(e.prog), 'aria-valuetext': `${numero(e.prog)} de ${puntosTexto(necesario)}` },
            h('span', { style: `width:${Math.min(100, 100 * e.prog / necesario)}%` })),
          boton(`Entrenar: ${minijuego}`, () => abrirEntreno(est.id), {
            foco: `entrenar-${est.id}`, clase: 'rpg-button rpg-button-small',
            etiqueta: `Entrenar ${est.nombre} con ${minijuego} (${core.COSTE_ENTRENO} de energía)`,
            apagado: p.energia < core.COSTE_ENTRENO || p.descanso
          })));
      });
      box.append(lista);
      box.append(h('p', { class: 'rpg-note' }, `Cada sesión gasta ${core.COSTE_ENTRENO} de energía. Logros: ${p.logros.length} de ${Object.keys(D.LOGROS).length} (en el menú, Esc).`));
    }

    function renderMapa(box) {
      const p = partida;
      const terreno = core.TERRENOS[core.terrenoEn(p.x, p.y)].nombre;
      const lugar = core.lugarEn(p.x, p.y);
      box.append(h('p', { class: 'rpg-sub' }, `X ${p.x} · Y ${p.y} · ${terreno} · zona ${core.zona(p.x, p.y)} · ${core.esDeNoche(p) ? 'noche' : 'día'}`));
      if (lugar) {
        const hecho = lugar.tipo !== 'pueblo' && core.completado(p, lugar.id);
        box.append(h('div', { class: 'rpg-card rpg-here' },
          h('p', null, h('strong', null, lugar.nombre), hecho ? ' (completado)' : ''),
          hecho ? null : boton(lugar.tipo === 'pueblo' ? 'Entrar en el pueblo (E)' : lugar.tipo === 'jefe' ? 'Enfrentarte al jefe (E)' : 'Investigar (E)', () => hacer(core.entrar), { foco: 'entrar' })));
      }
      const cerca = core.cercania(p);
      box.append(h('div', { class: 'rpg-radar', role: 'list', 'aria-label': 'Cercanía' },
        ['pueblo', 'jefe', 'evento'].map(tipo => {
          const c = cerca[tipo];
          const nombre = { pueblo: 'Pueblo', jefe: 'Jefe', evento: 'Evento' }[tipo];
          return h('div', { class: `rpg-radar-card is-${c.nivel}`, role: 'listitem', style: `--rpg-radar:${c.color}` },
            h('span', { class: 'rpg-radar-name' }, nombre),
            h('span', { class: 'rpg-radar-level' }, c.texto));
        })));
      const pad = h('div', { class: 'rpg-pad', role: 'group', 'aria-label': 'Moverse' },
        boton('↑', () => mover('norte'), { foco: 'norte', clase: 'rpg-pad-button is-n', etiqueta: 'Norte' }),
        boton('←', () => mover('oeste'), { foco: 'oeste', clase: 'rpg-pad-button is-o', etiqueta: 'Oeste' }),
        boton('→', () => mover('este'), { foco: 'este', clase: 'rpg-pad-button is-e', etiqueta: 'Este' }),
        boton('↓', () => mover('sur'), { foco: 'sur', clase: 'rpg-pad-button is-s', etiqueta: 'Sur' }));
      box.append(h('div', { class: 'rpg-map-actions' }, pad,
        h('div', { class: 'rpg-map-buttons' },
          boton('Cazar (C)', () => hacer(core.cazar), { foco: 'cazar', titulo: `Gasta ${core.COSTE_CAZA} de energía` }),
          boton(p.descanso ? 'Levantarse (R)' : 'Descansar (R)', alternarDescanso, { foco: 'descanso-mapa', clase: 'rpg-button rpg-button-secondary' }))));
      const activas = Object.keys(D.MISIONES).filter(id => p.misiones[id] === 'activa');
      if (activas.length) {
        box.append(h('h4', { class: 'rpg-h4' }, 'Misiones'), h('ul', { class: 'rpg-list' },
          activas.map(id => h('li', null, h('strong', null, D.MISIONES[id].titulo), `: ${D.MISIONES[id].texto}`, core.misionCumplida(p, id) ? h('em', null, ` Cumplida: vuelve con ${D.PNJ[D.MISIONES[id].pnj].nombre}.`) : null))));
      }
    }

    function descripcionObjeto(id) {
      const o = D.OBJETOS[id];
      if (o.texto) return o.texto;
      return `+${o.bono} de ${nombreEst(o.est)}.`;
    }

    function renderInventario(box) {
      const p = partida;
      box.append(h('ul', { class: 'rpg-equipo' }, D.RANURAS.map(ranura => {
        const id = p.equipo[ranura];
        return h('li', null, h('span', null, RANURA_NOMBRE[ranura]),
          h('strong', null, id ? D.OBJETOS[id].nombre : '—'),
          id ? boton('Quitar', () => hacer(core.desequipar, ranura), { foco: `quitar-${ranura}`, clase: 'rpg-link' }) : null);
      })));
      box.append(h('div', { class: 'rpg-filters', role: 'group', 'aria-label': 'Filtrar inventario' }, TIPOS_FILTRO.map(([id, texto]) =>
        h('button', { type: 'button', class: 'rpg-chip', 'aria-pressed': filtro === id ? 'true' : 'false', foco: `filtro-${id}`, on: { click: () => { filtro = id; renderUI(); } } }, texto))));
      const ids = Object.keys(p.inventario).filter(id => {
        const tipo = D.OBJETOS[id].tipo;
        if (filtro === 'todo') return true;
        if (filtro === 'consumible') return tipo === 'consumible' || tipo === 'arrojadizo';
        return tipo === filtro;
      });
      if (!ids.length) {
        box.append(h('p', { class: 'rpg-note' }, 'No tienes nada de este tipo.'));
        return;
      }
      box.append(h('ul', { class: 'rpg-items' }, ids.map(id => {
        const o = D.OBJETOS[id];
        const equipado = D.RANURAS.includes(o.tipo) && p.equipo[o.tipo] === id;
        let accionBoton = null;
        if (o.tipo === 'consumible') accionBoton = boton('Usar', () => hacer(core.usar, id), { foco: `usar-${id}`, clase: 'rpg-button rpg-button-small', etiqueta: `Usar ${o.nombre}` });
        else if (D.RANURAS.includes(o.tipo)) {
          accionBoton = equipado
            ? h('span', { class: 'rpg-tag' }, 'Equipado')
            : boton('Equipar', () => hacer(core.equipar, id), { foco: `equipar-${id}`, clase: 'rpg-button rpg-button-small', etiqueta: `Equipar ${o.nombre}` });
        }
        return h('li', { class: 'rpg-item' },
          h('div', null, h('strong', null, o.nombre), p.inventario[id] > 1 ? ` ×${p.inventario[id]}` : '', h('small', null, descripcionObjeto(id))),
          accionBoton);
      })));
    }

    /* --- Escenas --- */

    function tituloEscena(texto) {
      return h('h3', { class: 'rpg-h', id: 'rpg-escena-titulo', tabindex: '-1' }, texto);
    }

    function renderAviso(box) {
      box.append(tituloEscena(aviso.titulo), h('p', null, aviso.texto));
      if (aviso.lineas && aviso.lineas.length) box.append(h('ul', { class: 'rpg-list' }, aviso.lineas.map(linea => h('li', null, linea))));
      box.append(h('div', { class: 'rpg-actions' }, boton('Continuar', () => {
        aviso = null;
        renderUI();
        canvas.focus({ preventScroll: true });
      }, { foco: 'aviso-continuar' })));
    }

    function renderCombate(box) {
      const p = partida;
      const escena = p.escena;
      const e = escena.enemigo;
      const int = core.total(p, 'int');
      box.append(tituloEscena(`${e.nombre}${e.jefe ? '' : ` · nivel ${e.nivel}`}`));
      box.append(h('p', { class: 'rpg-sub' }, int >= 3
        ? `Fue ${e.fue} · Des ${e.des} · Con ${e.con} · vida ${e.vida}/${e.vidaMax}`
        : `Vida ${e.vida}/${e.vidaMax}. Con más Inteligencia verías sus estadísticas.`));
      const yo = core.total(p, 'fue');
      box.append(h('p', { class: 'rpg-sub' }, `Tú: Fue ${yo} · Des ${core.total(p, 'des')} · Con ${core.total(p, 'con')} · vida ${p.vida}/${core.vidaMaxima(p)}`));
      const log = [];
      if (escena.ultimo && escena.ultimo.quien === 'jugador' && escena.ultimo.dadoAtaque) {
        const u = escena.ultimo;
        log.push(`Tu ataque: ${core.total(p, 'des')} + ${u.dadoAtaque} contra ${e.des} + ${u.dadoDefensa}. ${u.acierto ? `Aciertas: ${u.dano} de daño${u.critico ? ' (crítico)' : ''}.` : 'Fallas.'}`);
      } else if (escena.ultimo && escena.ultimo.quien === 'huida') {
        log.push(`Huida: ${escena.ultimo.dadoAtaque} contra ${escena.ultimo.dadoDefensa}. No lo consigues.`);
      }
      if (escena.ultimoEnemigo) {
        const u = escena.ultimoEnemigo;
        log.push(`Su ataque: ${e.des} + ${u.dadoAtaque} contra ${core.total(p, 'des')} + ${u.dadoDefensa}. ${u.acierto ? `Te hace ${u.dano} de daño.` : 'Falla.'}`);
      }
      if (log.length) box.append(h('div', { class: 'rpg-log' }, log.map(linea => h('p', null, linea))));
      const huida = core.probabilidadHuida(p);
      box.append(h('div', { class: 'rpg-actions' },
        boton('Atacar (A)', () => hacer(core.atacar), { foco: 'atacar' }),
        boton(`Huir (H)${int >= 6 ? ` · ${Math.round(huida * 100)} %` : ''}`, () => hacer(core.huir), { foco: 'huir', clase: 'rpg-button rpg-button-secondary' }),
        boton(bolsa ? 'Cerrar bolsa (B)' : 'Bolsa (B)', () => { bolsa = !bolsa; renderUI(); }, { foco: 'bolsa', clase: 'rpg-button rpg-button-secondary', etiqueta: bolsa ? 'Cerrar bolsa' : 'Abrir bolsa' })));
      if (bolsa) {
        const usables = Object.keys(p.inventario).filter(id => ['consumible', 'arrojadizo'].includes(D.OBJETOS[id].tipo));
        box.append(usables.length
          ? h('ul', { class: 'rpg-items' }, usables.map(id => h('li', { class: 'rpg-item' },
            h('div', null, h('strong', null, D.OBJETOS[id].nombre), ` ×${p.inventario[id]}`, h('small', null, descripcionObjeto(id))),
            boton('Usar', () => { bolsa = false; hacer(core.usar, id); }, { foco: `bolsa-${id}`, clase: 'rpg-button rpg-button-small', etiqueta: `Usar ${D.OBJETOS[id].nombre}` }))))
          : h('p', { class: 'rpg-note' }, 'No llevas nada que puedas usar en combate.'));
      }
      box.append(h('p', { class: 'rpg-note' }, 'Acertar: Destreza + 1d6 contra Destreza + 1d6. Daño: Fuerza + 1d6 − ⌊Con/3⌋ del rival. Un 6 en el dado de ataque es crítico.'));
    }

    function textoTirada(t) {
      return `${nombreEst(t.est)} ${t.base} + dado ${t.dado} = ${t.base + t.dado} ${t.exito ? '>' : '≤'} ${t.desafio}: ${t.exito ? 'éxito' : 'fallo'}.`;
    }

    function renderEvento(box) {
      const p = partida;
      const escena = p.escena;
      const definicion = D.EVENTOS[escena.id];
      box.append(tituloEscena(definicion.nombre));
      if (escena.resultado) {
        const r = escena.resultado;
        if (r.tirada) box.append(h('p', { class: `rpg-roll ${r.exito ? 'is-ok' : 'is-ko'}` }, textoTirada(r.tirada)));
        box.append(h('p', null, r.texto));
        if (r.dano) box.append(h('p', { class: 'rpg-sub' }, `Pierdes ${r.dano} de vida.`));
        box.append(h('div', { class: 'rpg-actions' }, boton('Continuar', () => hacer(core.continuarEvento), { foco: 'evento-continuar' })));
        return;
      }
      box.append(h('p', null, definicion.etapas[escena.etapa].texto));
      const opciones = core.opcionesEvento(p);
      box.append(h('div', { class: 'rpg-options' }, opciones.map((op, i) => {
        let detalle = '';
        if (op.est) detalle = `${nombreEst(op.est)} > ${op.desafio}${op.pista ? ` · ${op.pista}` : ''}${op.peligro ? ' · arriesgado' : ''}`;
        return boton(h('span', null, `${i + 1}. ${op.texto}`), () => hacer(core.elegirOpcion, i), {
          foco: `opcion-${i}`, clase: 'rpg-option', apagado: !op.disponible,
          extra: detalle ? h('small', null, detalle) : null
        });
      })));
      box.append(h('p', { class: 'rpg-note' }, 'Tirada: estadística + 1d6, tiene que superar el desafío. Con Inteligencia 3 ves si es fácil o difícil, y con 6, el porcentaje.'));
    }

    function renderPueblo(box) {
      const p = partida;
      const lugar = D.LUGARES.find(item => item.id === p.escena.id);
      const pnjs = core.pnjsDe(lugar.id);
      if (!pueblo.pnj || !pnjs.includes(pueblo.pnj)) {
        box.append(tituloEscena(lugar.nombre), h('p', { class: 'rpg-sub' }, '¿Con quién quieres hablar?'));
        box.append(h('div', { class: 'rpg-options' }, pnjs.map(id => {
          const pnj = D.PNJ[id];
          const mision = pnj.mision && p.misiones[pnj.mision];
          const marca = pnj.mision && (!mision || (mision === 'activa' && core.misionCumplida(p, pnj.mision))) ? ' ★' : '';
          return boton(h('span', null, `${pnj.nombre}${marca}`), () => { pueblo = { pnj: id, tienda: 'comprar', dialogo: null }; renderUI(); }, {
            foco: `pnj-${id}`, clase: 'rpg-option', extra: h('small', null, pnj.oficio + (pnj.tienda ? ' · tienda' : ''))
          });
        })));
        box.append(h('div', { class: 'rpg-actions' },
          boton(`Dormir en la posada (${D.POSADA.precio} de oro)`, () => hacer(core.dormir), { foco: 'posada', clase: 'rpg-button rpg-button-secondary', titulo: 'Cura toda la vida y algo de energía' }),
          boton('Salir del pueblo', () => { pueblo = { pnj: null }; hacer(core.salirPueblo); }, { foco: 'salir-pueblo' })));
        return;
      }
      const pnjId = pueblo.pnj;
      const pnj = D.PNJ[pnjId];
      box.append(tituloEscena(`${pnj.nombre}, ${pnj.oficio.toLowerCase()}`));
      const dialogo = pueblo.dialogo;
      if (dialogo) {
        if (dialogo.tirada) box.append(h('p', { class: `rpg-roll ${dialogo.exito ? 'is-ok' : 'is-ko'}` }, textoTirada(dialogo.tirada)));
        box.append(h('p', { class: 'rpg-quote' }, dialogo.texto));
      } else {
        box.append(h('p', { class: 'rpg-quote' }, pnj.saludo));
      }
      box.append(h('div', { class: 'rpg-options' }, pnj.temas.map(tema => {
        const hecho = p.temas[`${pnjId}.${tema.id}`] === 'ok';
        const pista = tema.est && !hecho ? core.pistaProbabilidad(p, tema.est, tema.desafio) : null;
        const detalle = hecho ? 'Ya te lo ha contado' : tema.est ? `${nombreEst(tema.est)} > ${tema.desafio}${pista ? ` · ${pista}` : ''}` : '';
        return boton(h('span', null, tema.texto), () => {
          const r = hacer(core.hablar, pnjId, tema.id);
          if (r.ok) {
            pueblo.dialogo = { texto: r.texto, exito: r.exito, tirada: r.tirada };
            renderUI();
          }
        }, { foco: `tema-${tema.id}`, clase: 'rpg-option', extra: detalle ? h('small', null, detalle) : null });
      })));
      if (pnj.mision) {
        const mision = D.MISIONES[pnj.mision];
        const estado = p.misiones[pnj.mision];
        const caja = h('div', { class: 'rpg-card' }, h('h4', { class: 'rpg-h4' }, `Misión: ${mision.titulo}`), h('p', null, mision.texto));
        if (!estado) caja.append(boton('Aceptar misión', () => hacer(core.aceptarMision, pnj.mision), { foco: 'mision-aceptar', clase: 'rpg-button rpg-button-small' }));
        else if (estado === 'activa') {
          caja.append(core.misionCumplida(p, pnj.mision)
            ? boton('Entregar misión', () => {
              const r = hacer(core.entregarMision, pnj.mision);
              if (r.ok) {
                pueblo.dialogo = { texto: r.texto, exito: true };
                renderUI();
              }
            }, { foco: 'mision-entregar', clase: 'rpg-button rpg-button-small' })
            : h('p', { class: 'rpg-note' }, 'En curso.'));
        } else caja.append(h('p', { class: 'rpg-note' }, 'Completada.'));
        box.append(caja);
      }
      if (pnj.tienda) renderTienda(box, pnjId, pnj);
      box.append(h('div', { class: 'rpg-actions' }, boton('Volver a la plaza', () => { pueblo = { pnj: null }; renderUI(); }, { foco: 'plaza', clase: 'rpg-button rpg-button-secondary' })));
    }

    function renderTienda(box, pnjId, pnj) {
      const p = partida;
      const tienda = D.TIENDAS[pnj.tienda];
      const stock = core.existencias(p, pnj.tienda);
      box.append(h('h4', { class: 'rpg-h4' }, tienda.nombre));
      box.append(h('div', { class: 'rpg-filters', role: 'group', 'aria-label': 'Comprar o vender' },
        h('button', { type: 'button', class: 'rpg-chip', 'aria-pressed': pueblo.tienda === 'comprar' ? 'true' : 'false', foco: 'tienda-comprar', on: { click: () => { pueblo.tienda = 'comprar'; renderUI(); } } }, 'Comprar'),
        h('button', { type: 'button', class: 'rpg-chip', 'aria-pressed': pueblo.tienda === 'vender' ? 'true' : 'false', foco: 'tienda-vender', on: { click: () => { pueblo.tienda = 'vender'; renderUI(); } } }, 'Vender')));
      if (pueblo.tienda === 'comprar') {
        const ids = Object.keys(stock);
        box.append(ids.length ? h('ul', { class: 'rpg-items' }, ids.map(id => {
          const precio = core.precioCompra(p, id);
          return h('li', { class: 'rpg-item' },
            h('div', null, h('strong', null, D.OBJETOS[id].nombre), ` (quedan ${stock[id]})`, h('small', null, descripcionObjeto(id))),
            boton(`${precio} oro`, () => hacer(core.comprar, pnjId, id, 1), { foco: `comprar-${id}`, clase: 'rpg-button rpg-button-small', etiqueta: `Comprar ${D.OBJETOS[id].nombre} por ${precio} de oro`, apagado: p.oro < precio }));
        })) : h('p', { class: 'rpg-note' }, 'Se ha agotado todo. Vuelve mañana.'));
      } else {
        const ids = Object.keys(p.inventario);
        box.append(ids.length ? h('ul', { class: 'rpg-items' }, ids.map(id => {
          const precio = core.precioVenta(p, id);
          return h('li', { class: 'rpg-item' },
            h('div', null, h('strong', null, D.OBJETOS[id].nombre), ` ×${p.inventario[id]}`),
            boton(`${precio} oro`, () => hacer(core.vender, id, 1), { foco: `vender-${id}`, clase: 'rpg-button rpg-button-small', etiqueta: `Vender ${D.OBJETOS[id].nombre} por ${precio} de oro` }));
        })) : h('p', { class: 'rpg-note' }, 'No tienes nada que vender.'));
      }
      box.append(h('p', { class: 'rpg-note' }, 'El Carisma mejora los precios. Las existencias se reponen cada día.'));
    }

    /* --- Entrenamiento --- */

    function abrirEntreno(est) {
      if (!partida) return;
      if (partida.escena || partida.descanso) {
        showToast(partida.descanso ? 'Estás descansando: levántate primero.' : 'Termina primero lo que estás haciendo.', 2.6);
        audio.play('error');
        return;
      }
      const tipo = EST[est].minijuego;
      entreno = { est, tipo, fase: 'intro', mj: core.crearMinijuego(tipo, partida.est[est].v, 7), resultado: null };
      renderUI();
    }

    function empezarSesion() {
      const r = hacer(core.empezarEntreno, entreno.est);
      if (!r.ok) return;
      audio.unlock();
      entreno.mj = core.crearMinijuego(r.tipo, r.d, r.semilla);
      entreno.fase = 'jugando';
      cuentaMinijuego = null;
      claveOverlay = '';
      toast.classList.remove('is-visible');
      renderUI();
    }

    function terminarSesion() {
      const p = core.resultadoMinijuego(entreno.mj);
      const r = hacer(core.terminarEntreno, entreno.est, p);
      entreno.fase = 'resultado';
      entreno.resultado = Object.assign({ p }, r);
      overlay.hidden = true;
      claveOverlay = '';
      if (r.medalla) audio.play('victoria');
      renderUI();
      const texto = `${r.medalla ? `Medalla de ${MEDALLA_NOMBRE[r.medalla].toLowerCase()}. ` : ''}+${puntosTexto(r.puntos)} de entrenamiento.${r.subidas ? ` ${nombreEst(entreno.est)} sube a ${partida.est[entreno.est].v}.` : ''}`;
      showToast(texto, 4.5);
    }

    function abandonarSesion() {
      if (entreno && entreno.fase === 'jugando') core.abandonarEntreno(partida);
      entreno = null;
      overlay.hidden = true;
      claveOverlay = '';
      guardar();
      if (state === 'pausa') cerrarMenu();
      renderUI();
      canvas.focus({ preventScroll: true });
    }

    function renderEntreno(box) {
      const est = EST[entreno.est];
      const info = D.MINIJUEGOS[entreno.tipo];
      const e = partida.est[entreno.est];
      const necesario = core.puntosNecesarios(e.v);
      box.append(tituloEscena(`${est.nombre}: ${info.nombre}`));
      if (entreno.fase === 'intro') {
        box.append(h('p', null, info.texto), h('p', { class: 'rpg-sub' }, `Controles: ${info.controles}.`),
          h('p', { class: 'rpg-sub' }, `Dificultad ${e.v} · progreso ${numero(e.prog)} de ${puntosTexto(necesario)} · energía ${partida.energia}/${core.ENERGIA_MAX}`),
          h('p', { class: 'rpg-note' }, `Cada sesión gasta ${core.COSTE_ENTRENO} de energía y da de 0,5 a 3 puntos según lo bien que lo hagas (bronce, plata u oro).`),
          h('div', { class: 'rpg-actions' },
            boton('Empezar', empezarSesion, { foco: 'entreno-empezar' }),
            boton('Volver', () => { entreno = null; renderUI(); }, { foco: 'entreno-volver', clase: 'rpg-button rpg-button-secondary' })));
      } else if (entreno.fase === 'jugando') {
        box.append(h('p', null, info.texto), h('p', { class: 'rpg-sub' }, `Controles: ${info.controles}. Esc para pausar.`),
          h('div', { class: 'rpg-actions' }, boton('Abandonar', abandonarSesion, { foco: 'entreno-abandonar', clase: 'rpg-button rpg-button-secondary' })));
      } else {
        const r = entreno.resultado;
        box.append(h('p', { class: `rpg-result ${r.medalla ? `is-${r.medalla}` : ''}` }, r.medalla ? `Medalla de ${MEDALLA_NOMBRE[r.medalla].toLowerCase()}` : 'Sin medalla'),
          h('p', null, `Actuación: ${Math.round(r.p * 100)} %. Ganas ${puntosTexto(r.puntos)}.${r.subidas ? ` ¡${est.nombre} sube a ${e.v}!` : ''}`),
          h('p', { class: 'rpg-sub' }, `Progreso: ${numero(e.prog)} de ${puntosTexto(necesario)} · energía ${partida.energia}/${core.ENERGIA_MAX}`),
          h('div', { class: 'rpg-actions' },
            boton('Otra vez', () => { entreno.fase = 'intro'; entreno.mj = core.crearMinijuego(entreno.tipo, partida.est[entreno.est].v, 7); empezarSesion(); }, { foco: 'entreno-otra', apagado: partida.energia < core.COSTE_ENTRENO }),
            boton('Volver', () => { entreno = null; renderUI(); canvas.focus({ preventScroll: true }); }, { foco: 'entreno-volver', clase: 'rpg-button rpg-button-secondary' })));
      }
    }

    function accionMinijuego(accion) {
      if (!entreno || entreno.fase !== 'jugando' || state !== 'jugando') return;
      const mj = entreno.mj;
      const antes = { correctas: mj.correctas, puntos: mj.puntos, errores: mj.errores || 0, vacios: mj.vacios || 0, fallos: mj.fallos || 0 };
      core.accionMinijuego(mj, accion);
      if (mj.tipo === 'lenador' && mj.notas.length && mj.espera > 0.55) audio.play('hacha', { nota: mj.ultimo });
      else if (mj.tipo === 'runas' && accion.tipo === 'runa') audio.play(mj.pulsada && mj.pulsada.bien ? 'runa' : 'error', { i: accion.i });
      else if (mj.correctas > antes.correctas && accion.tipo !== 'soltar') audio.play('acierto');
      else if ((mj.errores || 0) > antes.errores || (mj.fallos || 0) > antes.fallos) audio.play('error');
      actualizarOverlay(true);
    }

    // Controles reales sobre el lienzo para cada minijuego.
    function actualizarOverlay(forzar) {
      if (!entreno || entreno.fase !== 'jugando') {
        if (!overlay.hidden || overlay.firstChild) {
          overlay.hidden = true;
          overlay.replaceChildren();
        }
        claveOverlay = '';
        return;
      }
      const mj = entreno.mj;
      const tipo = mj.tipo;
      let clave = tipo;
      if (tipo === 'charla') clave += `${mj.ronda}-${mj.estado}`;
      if (tipo === 'runas') clave += mj.estado;
      if (clave !== claveOverlay) {
        const foco = document.activeElement && overlay.contains(document.activeElement) ? document.activeElement.dataset.foco : null;
        overlay.replaceChildren(construirOverlay(mj));
        overlay.hidden = false;
        overlay.dataset.tipo = tipo;
        claveOverlay = clave;
        const objetivo = (foco && overlay.querySelector(`[data-foco="${foco}"]`)) || overlay.querySelector('[data-autofoco]');
        if (objetivo && (forzar || stage.contains(document.activeElement) || document.activeElement === document.body)) objetivo.focus({ preventScroll: true });
      }
      if (tipo === 'dianas') {
        overlay.querySelectorAll('.rpg-diana').forEach((celda, i) => {
          const c = mj.celdas[i];
          const destello = mj.destellos.find(item => item.i === i);
          celda.dataset.estado = c ? c.tipo : (destello ? destello.tipo : 'vacia');
          celda.setAttribute('aria-label', `Casilla ${i + 1}: ${c ? (c.tipo === 'diana' ? 'diana' : 'señuelo') : 'vacía'}`);
        });
      } else if (tipo === 'runas') {
        overlay.querySelectorAll('.rpg-runa').forEach((runa, i) => runa.classList.toggle('is-lit', mj.iluminada === i));
      } else if (tipo === 'meditacion') {
        const b = overlay.querySelector('.rpg-big');
        if (b) b.classList.toggle('is-down', mj.pulsado);
      }
    }

    function construirOverlay(mj) {
      const tipo = mj.tipo;
      if (tipo === 'dianas') {
        return h('div', { class: 'rpg-dianas', role: 'group', 'aria-label': 'Dianas' }, mj.celdas.map((_, i) => h('button', {
          type: 'button', class: 'rpg-diana', foco: `diana-${i}`, 'data-autofoco': i === 4 ? '' : null,
          on: { pointerdown: event => { event.preventDefault(); accionMinijuego({ tipo: 'celda', i }); }, click: event => { if (event.detail === 0) accionMinijuego({ tipo: 'celda', i }); } }
        }, h('span', { 'aria-hidden': 'true' }))));
      }
      if (tipo === 'runas') {
        const repetir = mj.estado === 'repetir';
        return h('div', { class: 'rpg-runas', role: 'group', 'aria-label': repetir ? 'Repite la secuencia' : 'Memoriza la secuencia' },
          Array.from({ length: mj.runas }, (_, i) => h('button', {
            type: 'button', class: 'rpg-runa', foco: `runa-${i}`, 'data-autofoco': i === 0 ? '' : null,
            'aria-label': `${i + 1}: ${NOMBRES_RUNAS[i]}`, 'aria-disabled': repetir ? null : 'true',
            on: { click: () => accionMinijuego({ tipo: 'runa', i }) }
          }, h('span', { 'aria-hidden': 'true' }, renderer.SIMBOLOS[i]), h('small', { 'aria-hidden': 'true' }, String(i + 1)))));
      }
      if (tipo === 'charla') {
        const actual = mj.actual;
        const caja = h('div', { class: 'rpg-charla' }, h('div', { class: 'rpg-charla-pistas' }, actual.pistas.map(pista => h('p', null, pista))));
        if (mj.estado === 'pregunta') {
          caja.append(h('div', { class: 'rpg-charla-opciones' }, actual.opciones.map((opcion, i) => h('button', {
            type: 'button', class: 'rpg-option', foco: `charla-${i}`, 'data-autofoco': i === 0 ? '' : null,
            on: { click: () => accionMinijuego({ tipo: 'respuesta', i }) }
          }, `${i + 1}. ${opcion.texto}`))));
        } else {
          const bien = mj.elegida >= 0 && actual.opciones[mj.elegida].correcta;
          caja.append(h('p', { class: `rpg-roll ${bien ? 'is-ok' : 'is-ko'}` }, mj.elegida < 0 ? 'Se te acabó el tiempo.' : bien ? '¡Le has caído bien!' : 'No le ha gustado nada.'));
        }
        return caja;
      }
      const textos = { lenador: 'Golpear', carrera: 'Paso', meditacion: 'Mantén para subir' };
      const b = h('button', {
        type: 'button', class: 'rpg-big', foco: 'pulsar', 'data-autofoco': '',
        on: {
          pointerdown: event => { event.preventDefault(); accionMinijuego({ tipo: 'pulsar' }); },
          pointerup: () => accionMinijuego({ tipo: 'soltar' }),
          pointerleave: () => accionMinijuego({ tipo: 'soltar' }),
          pointercancel: () => accionMinijuego({ tipo: 'soltar' }),
          contextmenu: event => event.preventDefault()
        }
      }, `${textos[tipo]} (Espacio)`);
      return h('div', { class: 'rpg-big-wrap' }, b);
    }

    /* --- Pintado de la interfaz --- */

    function escenaActual() {
      if (!partida) return '';
      if (entreno) return `entreno-${entreno.fase}`;
      if (aviso) return 'aviso';
      if (partida.escena) return partida.escena.tipo;
      return '';
    }

    function renderUI() {
      if (!partida) return;
      actualizarHud();
      const foco = document.activeElement && stage.contains(document.activeElement) ? document.activeElement.dataset.foco : null;
      const escena = escenaActual();
      const cambio = escena !== ultimaEscena;
      ultimaEscena = escena;
      if (!partida.escena || partida.escena.tipo !== 'pueblo') pueblo = { pnj: null, tienda: 'comprar', dialogo: null };
      if (!partida.escena || partida.escena.tipo !== 'combate') bolsa = false;
      stage.dataset.vista = escena ? escena.replace(/-.*/, '') : 'mapa';
      if (escena) {
        tablist.hidden = true;
        Object.values(tabs).forEach(([, panel_]) => { panel_.hidden = true; });
        escenaBox.hidden = false;
        escenaBox.replaceChildren();
        if (escena.startsWith('entreno')) renderEntreno(escenaBox);
        else if (escena === 'aviso') renderAviso(escenaBox);
        else if (escena === 'combate') renderCombate(escenaBox);
        else if (escena === 'evento') renderEvento(escenaBox);
        else if (escena === 'pueblo') renderPueblo(escenaBox);
      } else {
        tablist.hidden = false;
        escenaBox.hidden = true;
        escenaBox.replaceChildren();
        Object.entries(tabs).forEach(([id, [, panel_]]) => {
          panel_.hidden = id !== tab;
          panel_.replaceChildren();
        });
        const box = tabs[tab][1];
        if (tab === 'personaje') renderPersonaje(box);
        else if (tab === 'inventario') renderInventario(box);
        else renderMapa(box);
      }
      actualizarOverlay(cambio);
      // Mantiene el foco en el mismo control, o lo lleva a la escena nueva.
      let destino = foco ? stage.querySelector(`[data-foco="${foco}"]`) : null;
      if (cambio && escena && !escena.startsWith('entreno-jugando')) destino = escenaBox.querySelector('button');
      // Al acabar un minijuego, el foco va al título: así el Espacio que aún se está
      // soltando no pulsa «Otra vez» sin querer.
      if (cambio && escena === 'entreno-resultado') destino = escenaBox.querySelector('h3');
      if (cambio && !escena && foco && !destino) destino = canvas;
      if (destino && state === 'jugando' && document.activeElement !== destino) destino.focus({ preventScroll: true });
      else if (foco && !destino && state === 'jugando') canvas.focus({ preventScroll: true });
      canvas.setAttribute('aria-label', describirLienzo());
    }

    function describirLienzo() {
      if (!partida) return 'Juego RPG';
      const vista = stage.dataset.vista;
      if (vista === 'combate' && partida.escena) return `Combate contra ${partida.escena.enemigo.nombre}.`;
      if (vista === 'entreno') return `Minijuego de entrenamiento: ${D.MINIJUEGOS[entreno.tipo].nombre}.`;
      if (vista === 'pueblo') return 'Pueblo.';
      const terreno = core.TERRENOS[core.terrenoEn(partida.x, partida.y)].nombre;
      return `Mapa. Estás en X ${partida.x}, Y ${partida.y}, en ${terreno.toLowerCase()}. Muévete con las flechas o WASD, o pulsa en una casilla.`;
    }

    /* --- Menú, creación y pausa --- */

    function abrirPanel(titulo, cuerpo, acciones) {
      panelTitle.textContent = titulo;
      panelBody.replaceChildren(...cuerpo);
      panelActions.replaceChildren(...acciones);
      panel.hidden = false;
      const primero = panel.querySelector('input:checked, input[type="text"], button');
      if (primero) primero.focus({ preventScroll: true });
    }

    function cerrarPanel() {
      panel.hidden = true;
    }

    function setState(next) {
      state = next;
      stage.dataset.state = next;
      pauseButton.hidden = next !== 'jugando';
    }

    function mostrarMenuInicial(mensaje) {
      setState('menu');
      const cuerpo = [h('p', null, 'Entrena cada estadística con su minijuego, explora la comarca, caza, combate con dados y vence a los jefes. Versión actualizada de mi TFG.')];
      if (mensaje) cuerpo.push(h('p', { class: 'rpg-note' }, mensaje));
      const acciones = [];
      if (partida) {
        cuerpo.push(h('p', { class: 'rpg-sub' }, `Partida guardada: ${partida.nombre}, ${D.CLASES[partida.clase].nombre.toLowerCase()} de nivel ${core.nivel(partida)} · día ${core.dia(partida)}.`));
        acciones.push(boton('Continuar', continuarPartida), boton('Nueva partida', () => confirmarReinicio(true), { clase: 'rpg-button rpg-button-secondary' }));
      } else {
        acciones.push(boton('Nueva partida', mostrarCreacion));
      }
      abrirPanel('RPG', cuerpo, acciones);
      requestFrame();
    }

    function mostrarCreacion() {
      setState('menu');
      const input = h('input', { type: 'text', id: 'rpg-nombre', class: 'rpg-input', maxlength: '20', autocomplete: 'off', placeholder: 'Aventurero', value: '' });
      const clases = h('fieldset', { class: 'rpg-choice' }, h('legend', null, 'Clase'),
        Object.entries(D.CLASES).map(([id, clase], i) => h('label', null,
          h('input', { type: 'radio', name: 'rpg-clase', value: id, checked: i === 0 ? true : null }),
          h('span', null, h('strong', null, clase.nombre), h('small', null, `${nombreEst(clase.est)} 3 · ${clase.texto}`)))));
      const empezar = () => {
        const elegida = stage.querySelector('input[name="rpg-clase"]:checked');
        nuevaPartida(input.value, elegida ? elegida.value : 'guerrero');
      };
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          empezar();
        }
      });
      abrirPanel('Nuevo personaje', [
        h('label', { class: 'rpg-label', for: 'rpg-nombre' }, 'Nombre'), input, clases,
        h('p', { class: 'rpg-note' }, 'Todas las clases empiezan con 1 en cada estadística y 3 en la suya: nivel 8.')
      ], [boton('Empezar', empezar), boton('Volver', () => mostrarMenuInicial(), { clase: 'rpg-button rpg-button-secondary' })]);
      input.focus({ preventScroll: true });
    }

    function nuevaPartida(nombre, clase) {
      audio.unlock();
      partida = core.nuevaPartida({ nombre, clase, ahora: Date.now() });
      entreno = null;
      aviso = null;
      tab = 'mapa';
      renderer.efecto({ tipo: 'saltar' });
      guardar();
      empezarAJugar();
      showToast(`Bienvenido a Castanal, ${partida.nombre}. Habla con sus vecinos, entrena y explora.`, 5);
    }

    function continuarPartida() {
      audio.unlock();
      renderer.efecto({ tipo: 'saltar' });
      empezarAJugar();
    }

    function empezarAJugar() {
      setState('jugando');
      cerrarPanel();
      demo = null;
      ultimaEscena = null;
      setTab(tab);
      canvas.focus({ preventScroll: true });
      requestFrame();
    }

    function abrirMenu(vista = 'principal') {
      if (state !== 'jugando' && state !== 'pausa') return;
      setState('pausa');
      if (vista === 'logros') {
        abrirPanel('Logros', [h('ul', { class: 'rpg-logros' }, Object.entries(D.LOGROS).map(([id, logro]) => {
          const tiene = partida.logros.includes(id);
          return h('li', { class: tiene ? 'is-done' : '' }, h('strong', null, `${tiene ? '✓ ' : ''}${logro.nombre}`), h('small', null, logro.texto));
        }))], [boton('Volver', () => abrirMenu())]);
        return;
      }
      if (vista === 'controles') {
        abrirPanel('Controles', [h('ul', { class: 'rpg-list' },
          h('li', null, 'Flechas o WASD: moverse. También puedes pulsar en una casilla del mapa.'),
          h('li', null, 'C: cazar · R: descansar o levantarse · E: entrar · 1, 2, 3: pestañas.'),
          h('li', null, 'En combate: A atacar, H huir, B bolsa. En eventos: 1 a 3 para elegir.'),
          h('li', null, 'Minijuegos: Espacio, clic o toque; Dianas con el teclado numérico o Q W E / A S D / Z X C; Runas y Charla con los números.'),
          h('li', null, 'Esc: menú y pausa · M: sonido.'))], [boton('Volver', () => abrirMenu())]);
        return;
      }
      const cuerpo = [h('p', { class: 'rpg-sub' }, `${partida.nombre} · ${D.CLASES[partida.clase].nombre} de nivel ${core.nivel(partida)} · día ${core.dia(partida)}, ${horaTexto(partida)}`)];
      if (entreno && entreno.fase === 'jugando') cuerpo.push(h('p', { class: 'rpg-note' }, 'El minijuego está en pausa.'));
      const acciones = [boton('Continuar', cerrarMenu)];
      if (entreno && entreno.fase === 'jugando') acciones.push(boton('Abandonar sesión', abandonarSesion, { clase: 'rpg-button rpg-button-secondary' }));
      acciones.push(
        boton(`Logros (${partida.logros.length})`, () => abrirMenu('logros'), { clase: 'rpg-button rpg-button-secondary' }),
        boton('Controles', () => abrirMenu('controles'), { clase: 'rpg-button rpg-button-secondary' }),
        boton('Empezar de nuevo', () => confirmarReinicio(false), { clase: 'rpg-button rpg-button-danger' }));
      abrirPanel('Menú', cuerpo, acciones);
    }

    function cerrarMenu() {
      if (state !== 'pausa') return;
      setState('jugando');
      cerrarPanel();
      lastFrame = 0;
      renderUI();
      const destino = overlay.hidden ? null : overlay.querySelector('[data-autofoco]');
      (destino || canvas).focus({ preventScroll: true });
      requestFrame();
    }

    function confirmarReinicio(desdeMenu) {
      if (!desdeMenu) setState('pausa');
      abrirPanel('¿Empezar de nuevo?', [h('p', null, `Se borrará la partida de ${partida.nombre} (nivel ${core.nivel(partida)}). No se puede deshacer.`)], [
        boton('Sí, empezar de nuevo', () => {
          borrarPartida();
          partida = null;
          entreno = null;
          aviso = null;
          overlay.hidden = true;
          overlay.replaceChildren();
          iniciarDemo();
          mostrarCreacion();
        }, { clase: 'rpg-button rpg-button-danger' }),
        boton('Cancelar', () => (desdeMenu ? mostrarMenuInicial() : abrirMenu()), { clase: 'rpg-button rpg-button-secondary' })
      ]);
    }

    /* --- Demostración de fondo en el menú --- */

    function iniciarDemo() {
      const semilla = Math.floor(Math.random() * 1e9);
      demo = core.nuevaPartida({ seed: semilla, clase: Object.keys(D.CLASES)[semilla % 6], nombre: 'Demo' });
      demo.bot = core.crearBot(semilla, 0.7);
      demo.reloj = { ahora: 0 };
      demo.espera = 0;
      renderer.efecto({ tipo: 'saltar' });
    }

    function pasoDemo(dt) {
      if (!demo) return;
      demo.espera -= dt;
      if (demo.espera > 0) return;
      for (let i = 0; i < 30; i++) {
        const [nombre] = core.pasoBot(demo, demo.bot, demo.reloj);
        if (['mover', 'atacar', 'huir', 'entrar', 'salir', 'opcion', 'cazar', 'lanzar'].includes(nombre)) {
          demo.espera = nombre === 'mover' ? 0.38 : 0.9;
          break;
        }
      }
      procesarEventos(true);
      if (core.nivel(demo) > 60) iniciarDemo();
    }

    /* --- Controles --- */

    function tecladoLibre(event) {
      const target = event.target;
      if (!target || !target.tagName) return true;
      return !['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
    }

    function teclaMinijuego(event, abajo) {
      const mj = entreno.mj;
      const code = event.code;
      if (['lenador', 'carrera', 'meditacion'].includes(mj.tipo) && (code === 'Space' || code === 'Enter')) {
        event.preventDefault();
        if (abajo && !event.repeat) accionMinijuego({ tipo: 'pulsar' });
        else if (!abajo) accionMinijuego({ tipo: 'soltar' });
        return true;
      }
      if (!abajo) return false;
      if (mj.tipo === 'dianas' && code in DIANA_KEYS) {
        event.preventDefault();
        if (!event.repeat) accionMinijuego({ tipo: 'celda', i: DIANA_KEYS[code] });
        return true;
      }
      const digito = /^(Digit|Numpad)([1-9])$/.exec(code);
      if (digito && (mj.tipo === 'runas' || mj.tipo === 'charla')) {
        event.preventDefault();
        if (!event.repeat) accionMinijuego(mj.tipo === 'runas' ? { tipo: 'runa', i: Number(digito[2]) - 1 } : { tipo: 'respuesta', i: Number(digito[2]) - 1 });
        return true;
      }
      if (code === 'Space' && mj.tipo === 'dianas') {
        event.preventDefault();
        return true;
      }
      return false;
    }

    function initControls() {
      document.addEventListener('keydown', event => {
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.key === 'F11' && document.fullscreenElement === stage) {
          event.preventDefault();
          document.exitFullscreen();
          return;
        }
        if (event.key === 'Escape' && !event.repeat) {
          if (performance.now() - lastFullscreenChange < 400) return;
          if (state === 'jugando') {
            event.preventDefault();
            abrirMenu();
          } else if (state === 'pausa') {
            event.preventDefault();
            cerrarMenu();
          }
          return;
        }
        if (state !== 'jugando' && state !== 'pausa') return;
        if (!tecladoLibre(event)) return;
        if (event.code === 'KeyM' && !event.repeat && !(entreno && entreno.fase === 'jugando' && entreno.mj.tipo === 'dianas')) {
          toggleMuted();
          return;
        }
        if (state !== 'jugando' || !partida) return;
        // Solo actúa sobre el juego si el foco está dentro de él (o en ninguna parte).
        if (!stage.contains(event.target) && event.target !== document.body) return;
        if (entreno && entreno.fase === 'jugando') {
          teclaMinijuego(event, true);
          return;
        }
        if (entreno || aviso) return;
        const escena = partida.escena;
        const enTabs = tablist.contains(event.target);
        if (escena && escena.tipo === 'combate') {
          const acciones = { KeyA: core.atacar, KeyH: core.huir };
          if (acciones[event.code] && !event.repeat) {
            event.preventDefault();
            hacer(acciones[event.code]);
          } else if (event.code === 'KeyB' && !event.repeat) {
            bolsa = !bolsa;
            renderUI();
          }
          return;
        }
        if (escena && escena.tipo === 'evento') {
          const digito = /^(Digit|Numpad)([1-9])$/.exec(event.code);
          if (digito && !escena.resultado && !event.repeat) {
            event.preventDefault();
            hacer(core.elegirOpcion, Number(digito[2]) - 1);
          }
          return;
        }
        if (escena) return;
        if (MOVE_KEYS[event.code] && !(enTabs && event.code.startsWith('Arrow'))) {
          event.preventDefault();
          ruta = null;
          mover(MOVE_KEYS[event.code]);
          return;
        }
        if (event.repeat) return;
        if (event.code === 'KeyC') hacer(core.cazar);
        else if (event.code === 'KeyR') alternarDescanso();
        else if (event.code === 'KeyE') hacer(core.entrar);
        else if (/^Digit[123]$/.test(event.code)) setTab(['personaje', 'mapa', 'inventario'][Number(event.code.slice(5)) - 1], enTabs);
      });

      document.addEventListener('keyup', event => {
        if (state === 'jugando' && entreno && entreno.fase === 'jugando' && tecladoLibre(event)) teclaMinijuego(event, false);
      });

      // Pestañas: flechas entre ellas, como manda el patrón de pestañas.
      Object.entries(tabs).forEach(([id, [boton_]]) => {
        boton_.addEventListener('click', () => setTab(id));
        boton_.addEventListener('keydown', event => {
          const orden = ['personaje', 'mapa', 'inventario'];
          const actual = orden.indexOf(id);
          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            event.stopPropagation();
            setTab(orden[(actual + (event.key === 'ArrowRight' ? 1 : 2)) % 3], true);
          }
        });
      });

      // Lienzo: pulsar una casilla mueve hacia ella; en los minijuegos, pulsar es actuar.
      canvas.addEventListener('pointerdown', event => {
        if (state !== 'jugando' || !partida) return;
        if (entreno && entreno.fase === 'jugando') {
          if (['lenador', 'carrera', 'meditacion'].includes(entreno.mj.tipo)) {
            event.preventDefault();
            accionMinijuego({ tipo: 'pulsar' });
          }
          return;
        }
        if (partida.escena || entreno || aviso || (event.pointerType === 'mouse' && event.button !== 0)) return;
        const bounds = canvas.getBoundingClientRect();
        const celda = renderer.celdaEn(event.clientX - bounds.left, event.clientY - bounds.top);
        if (!celda || (celda.x === partida.x && celda.y === partida.y)) return;
        event.preventDefault();
        audio.unlock();
        ruta = { x: celda.x, y: celda.y, espera: 0 };
      });
      const soltar = () => {
        if (state === 'jugando' && entreno && entreno.fase === 'jugando') accionMinijuego({ tipo: 'soltar' });
      };
      canvas.addEventListener('pointerup', soltar);
      canvas.addEventListener('pointercancel', soltar);
      canvas.addEventListener('pointermove', event => {
        if (event.pointerType !== 'mouse' || !partida || state !== 'jugando' || partida.escena || entreno) {
          hover = null;
          return;
        }
        const bounds = canvas.getBoundingClientRect();
        hover = renderer.celdaEn(event.clientX - bounds.left, event.clientY - bounds.top);
      });
      canvas.addEventListener('pointerleave', () => { hover = null; });
      canvas.addEventListener('contextmenu', event => {
        if (state === 'jugando') event.preventDefault();
      });

      pauseButton.addEventListener('click', () => abrirMenu());
      soundButton.addEventListener('click', () => {
        audio.unlock();
        toggleMuted();
      });
      panel.addEventListener('keydown', event => {
        if (event.key !== 'Tab') return;
        const focusables = Array.from(panel.querySelectorAll('button, input')).filter(el => !el.hidden && el.offsetParent !== null);
        if (!focusables.length) return;
        const primero = focusables[0];
        const ultimo = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === primero) {
          event.preventDefault();
          ultimo.focus();
        } else if (!event.shiftKey && document.activeElement === ultimo) {
          event.preventDefault();
          primero.focus();
        }
      });
    }

    // Camino automático hacia la casilla pulsada: un paso cada poco tiempo.
    function avanzarRuta(dt) {
      if (!ruta || !partida || state !== 'jugando') return;
      if (partida.escena || entreno || aviso || partida.descanso) {
        ruta = null;
        return;
      }
      ruta.espera -= dt;
      if (ruta.espera > 0) return;
      const direccion = core.caminoHacia(partida, ruta.x, ruta.y);
      if (!direccion) {
        if (!(partida.x === ruta.x && partida.y === ruta.y)) showToast('No hay camino hasta allí.', 2);
        ruta = null;
        return;
      }
      ultimoMovimiento = 0;
      const r = mover(direccion);
      ruta.espera = 0.17;
      if (!r.ok || partida.escena || core.lugarEn(partida.x, partida.y)) ruta = null;
      if (ruta && partida.x === ruta.x && partida.y === ruta.y) ruta = null;
    }

    function rutaPrevista() {
      if (!ruta || !partida) return null;
      const puntos = [];
      const copia = { x: partida.x, y: partida.y };
      for (let i = 0; i < 40; i++) {
        const direccion = core.caminoHacia(copia, ruta.x, ruta.y);
        if (!direccion) break;
        copia.x += core.DIRECCIONES[direccion][0];
        copia.y += core.DIRECCIONES[direccion][1];
        puntos.push([copia.x, copia.y]);
      }
      return puntos;
    }

    /* --- Pantalla completa --- */

    function initFullscreen() {
      if (!document.fullscreenEnabled || !stage.requestFullscreen) {
        fullscreenButton.hidden = true;
        return;
      }
      fullscreenButton.addEventListener('click', () => {
        if (document.fullscreenElement === stage) {
          document.exitFullscreen();
          return;
        }
        stage.requestFullscreen().then(() => {
          if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock(['Escape']).catch(() => {});
        }).catch(() => showToast('El navegador no permite la pantalla completa.', 4));
      });
      document.addEventListener('fullscreenchange', () => {
        lastFullscreenChange = performance.now();
        const isFullscreen = document.fullscreenElement === stage;
        const label = isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa';
        stage.classList.toggle('is-fullscreen', isFullscreen);
        fullscreenButton.setAttribute('aria-label', label);
        fullscreenButton.title = label;
        if (isFullscreen) {
          showToast(coarsePointerQuery.matches
            ? 'Toca de nuevo el botón para volver a pantalla normal'
            : 'Pulsa F11 para volver a pantalla normal', 5);
        } else {
          toast.classList.remove('is-visible');
          if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock();
          if (entreno && entreno.fase === 'jugando') abrirMenu();
        }
      });
    }

    /* --- Bucle --- */

    function modoLienzo() {
      const p = partida || demo;
      if (!p) return 'mapa';
      if (partida && entreno) return 'minijuego';
      if (p.escena && p.escena.tipo === 'combate') return 'combate';
      if (p.escena && p.escena.tipo === 'pueblo') return 'pueblo';
      if (p.escena && p.escena.tipo === 'evento') return 'evento';
      return 'mapa';
    }

    function needsFrames() {
      return stageVisible && !document.hidden && (state === 'jugando' || state === 'menu' || (state === 'pausa' && !entreno));
    }

    function requestFrame() {
      if (!frameRequest) {
        lastFrame = 0;
        frameRequest = requestAnimationFrame(frame);
      }
    }

    function frame(now) {
      frameRequest = 0;
      const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 0.05) : 1 / 60;
      lastFrame = now;
      if (state === 'menu') pasoDemo(dt);
      if (state === 'jugando' && entreno && entreno.fase === 'jugando') {
        core.pasoMinijuego(entreno.mj, dt);
        const mj = entreno.mj;
        // Sonidos por lo que pasa solo (pulsos perdidos en la carrera, por ejemplo).
        const resumen = `${mj.fallos || 0}`;
        if (cuentaMinijuego !== null && resumen !== cuentaMinijuego && mj.tipo === 'carrera') audio.play('error');
        cuentaMinijuego = resumen;
        actualizarOverlay(false);
        if (mj.fin) terminarSesion();
      }
      if (state === 'jugando') avanzarRuta(dt);
      const p = partida || demo;
      if (p) {
        const escena = p.escena && p.escena.tipo === 'evento' ? D.EVENTOS[p.escena.id].nombre : '';
        renderer.draw({
          modo: modoLienzo(),
          partida: p,
          mj: entreno ? entreno.mj : null,
          ruta: state === 'jugando' ? rutaPrevista() : null,
          hover: state === 'jugando' ? hover : null,
          titulo: escena,
          hud: !partida
        }, dt);
      }
      if (needsFrames()) frameRequest = requestAnimationFrame(frame);
    }

    function resize() {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      renderer.resize(width, height, Math.min(2, Math.max(1, window.devicePixelRatio || 1)));
      lastFrame = 0;
      if (!frameRequest) frame(performance.now());
    }

    // Descanso en tiempo real: se recalcula cada segundo a partir de las marcas de tiempo.
    function tic() {
      if (!partida) return;
      if (partida.descanso) {
        const cambio = core.actualizar(partida, Date.now());
        if (cambio) {
          procesarEventos();
          actualizarHud();
          const reloj = stage.querySelector('[data-reloj="descanso"]');
          if (!partida.descanso || !reloj) renderUI();
          else reloj.textContent = `Descansando… recuperado del todo en ${formatTime(core.tiempoRecuperacion(partida))}.`;
        }
        if (Date.now() - ultimoGuardado > 10000) guardar();
      }
    }

    function initVisibility() {
      new ResizeObserver(resize).observe(canvas);
      const pausar = () => {
        if (state === 'jugando' && entreno && entreno.fase === 'jugando') abrirMenu();
      };
      window.addEventListener('blur', pausar);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          pausar();
          guardar();
        } else if (partida) {
          tic();
          requestFrame();
        }
      });
      window.addEventListener('pagehide', guardar);
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(entries => {
          const ratio = entries[entries.length - 1].intersectionRatio;
          stageVisible = ratio > 0;
          if (ratio < 0.2) pausar();
          if (needsFrames()) requestFrame();
        }, { threshold: [0, 0.2, 0.5] }).observe(stage);
      }
      setInterval(tic, 1000);
    }

    /* --- Arranque --- */

    initControls();
    soundButton.hidden = !audio.available;
    applyMuted();
    initFullscreen();
    initVisibility();
    iniciarDemo();
    resize();

    const leida = leerPartida();
    partida = leida.partida;
    let mensaje = leida.error ? 'No se ha podido leer la partida guardada (formato desconocido o dañado). Puedes empezar una nueva.' : '';
    if (partida && partida.descanso) {
      const vida = partida.vida;
      const energia = partida.energia;
      core.actualizar(partida, Date.now());
      partida.eventos.length = 0;
      const ganado = [
        partida.vida > vida ? `+${partida.vida - vida} de vida` : '',
        partida.energia > energia ? `+${partida.energia - energia} de energía` : ''
      ].filter(Boolean).join(' y ');
      if (ganado) mensaje = `Mientras no estabas has descansado: ${ganado}.`;
      guardar();
    }
    mostrarMenuInicial(mensaje);
    // En la carga, el foco no debe saltar al juego.
    if (stage.contains(document.activeElement)) document.activeElement.blur();
    requestFrame();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initRpg);
  } else {
    initRpg();
  }
})();
