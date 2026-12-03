/**
 * Billar: bucle de juego, controles, paneles y pantalla completa.
 * Lo usan la página del proyecto y la versión descargable.
 */
(function () {
  'use strict';

  const RECORD_KEY = 'billar-record';
  const MUTED_KEY = 'billar-silencio';
  const AIM_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
  const MOVE_KEYS = {
    KeyW: [0, -1],
    KeyS: [0, 1],
    KeyA: [-1, 0],
    KeyD: [1, 0]
  };
  const GROUP_NAMES = { lisas: 'Lisas', rayadas: 'Rayadas' };
  const FOUL_TEXT = {
    scratch: ['la blanca ha entrado', 'la blanca ha entrado'],
    miss: ['no has tocado ninguna bola', 'no ha tocado ninguna bola'],
    wrong: ['has tocado primero una bola que no era tuya', 'ha tocado primero una bola que no era suya']
  };

  function initBillar() {
    const stage = document.getElementById('billar-game');
    if (!stage || !window.BillarCore || !window.BillarRender || !window.BillarAudio) return;

    const { STEP, TABLE, PULL_MAX, LEVELS, clamp, createGame } = window.BillarCore;
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const coarsePointerQuery = window.matchMedia('(pointer: coarse)');
    const find = id => document.getElementById(id);

    const canvas = find('billar-canvas');
    const panel = find('billar-panel');
    const panelTitle = find('billar-panel-title');
    const panelText = find('billar-panel-text');
    const panelStats = find('billar-panel-stats');
    const options = find('billar-options');
    const levelChoice = find('billar-levels');
    const primaryButton = find('billar-primary');
    const restartButton = find('billar-restart');
    const menuButton = find('billar-menu');
    const pauseButton = find('billar-pause');
    const soundButton = find('billar-sound');
    const fullscreenButton = find('billar-fullscreen');
    const toast = find('billar-toast');
    const hud = {
      turnItem: find('billar-hud-turn'),
      turn: find('billar-turn'),
      shots: find('billar-shots'),
      time: find('billar-time'),
      leftItem: find('billar-hud-left'),
      left: find('billar-left'),
      youItem: find('billar-hud-you'),
      you: find('billar-you'),
      cpuItem: find('billar-hud-cpu'),
      cpu: find('billar-cpu')
    };

    const renderer = window.BillarRender.createRenderer(canvas, {
      reducedMotion: () => reducedMotionQuery.matches
    });
    const audio = window.BillarAudio.createAudio();

    // Estados: menu, playing, paused, ended.
    let state = 'menu';
    let game = createGame({ demo: true });
    let demoTimer = 0;
    let endTimer = 0;
    let accumulator = 0;
    let lastFrame = 0;
    let frameRequest = 0;
    let maxRatio = 2;
    let slowFrames = 0;
    let stageVisible = true;
    let lastFullscreenChange = -1000;
    let toastTimer = 0;
    let muted = readMuted();
    let lastHud = '';

    // Apuntado: con el puntero (arrastrando desde la blanca) o con el teclado.
    const aim = { source: null, pointerId: null, x: 0, y: 0, angle: 0, power: 0.5 };
    const placing = { pointerId: null };
    const keys = new Set();

    /* --- Textos --- */

    function formatTime(seconds) {
      const total = Math.floor(seconds);
      return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
    }

    function showToast(message, seconds) {
      toast.textContent = message;
      toast.classList.add('is-visible');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('is-visible'), seconds * 1000);
    }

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
        // Sin almacenamiento disponible: la preferencia solo dura esta visita.
      }
      applyMuted();
    }

    /* --- Récord y opciones --- */

    function readRecord() {
      let record = null;
      try {
        record = JSON.parse(localStorage.getItem(RECORD_KEY));
      } catch (error) {
        record = null;
      }
      record = record && typeof record === 'object' ? record : {};
      record.cpu = record.cpu && typeof record.cpu === 'object' ? record.cpu : {};
      return record;
    }

    function writeRecord(record) {
      try {
        localStorage.setItem(RECORD_KEY, JSON.stringify(record));
      } catch (error) {
        // Sin almacenamiento disponible: el récord no se guarda.
      }
    }

    function getChoice() {
      const mode = stage.querySelector('input[name="billar-mode"]:checked');
      const level = stage.querySelector('input[name="billar-level"]:checked');
      return {
        mode: mode && mode.value === 'cpu' ? 'cpu' : 'solo',
        level: level && LEVELS[level.value] ? level.value : 'normal'
      };
    }

    function setChoice({ mode, level }) {
      const modeInput = stage.querySelector(`input[name="billar-mode"][value="${mode === 'cpu' ? 'cpu' : 'solo'}"]`);
      const levelInput = stage.querySelector(`input[name="billar-level"][value="${LEVELS[level] ? level : 'normal'}"]`);
      if (modeInput) modeInput.checked = true;
      if (levelInput) levelInput.checked = true;
    }

    function describeRecord(choice) {
      const record = readRecord();
      if (choice.mode === 'solo') {
        return record.solo
          ? `Tu récord: mesa limpia en ${record.solo.shots} tiros.`
          : 'Intenta hacerlo con los menos tiros posibles.';
      }
      const score = record.cpu[choice.level];
      const name = LEVELS[choice.level].name;
      if (!score || !(score.won + score.lost)) return `Nivel ${name}: aún no has jugado.`;
      const wins = score.won === 1 ? '1 victoria' : `${score.won} victorias`;
      const losses = score.lost === 1 ? '1 derrota' : `${score.lost} derrotas`;
      return `Nivel ${name}: ${wins} y ${losses}.`;
    }

    function updateMenuText() {
      const choice = getChoice();
      levelChoice.hidden = choice.mode !== 'cpu';
      panelText.textContent = choice.mode === 'cpu'
        ? `Bola 8 contra la CPU: lisas o rayadas y, al final, la negra. ${describeRecord(choice)}`
        : `Mete todas las bolas y, al final, la negra. ${describeRecord(choice)}`;
    }

    // Guarda el resultado; devuelve true si es un récord nuevo (modo Solo).
    function saveResult(won) {
      const record = readRecord();
      record.last = { mode: game.mode, level: game.level };
      let isRecord = false;
      if (game.mode === 'solo') {
        const best = record.solo;
        if (won && (!best || game.shots[0] < best.shots || (game.shots[0] === best.shots && game.endTime < best.time))) {
          record.solo = { shots: game.shots[0], time: game.endTime };
          isRecord = true;
        }
      } else {
        const score = record.cpu[game.level] || { won: 0, lost: 0 };
        if (won) score.won++;
        else score.lost++;
        record.cpu[game.level] = score;
      }
      writeRecord(record);
      return isRecord;
    }

    /* --- Paneles --- */

    function setState(next) {
      state = next;
      stage.dataset.state = next;
      pauseButton.hidden = next !== 'playing';
      if (next !== 'playing') cancelAim();
    }

    function showPanel({ title, text, primary, restart, menu, stats, choose }) {
      panelTitle.textContent = title;
      panelText.textContent = text;
      primaryButton.textContent = primary;
      restartButton.hidden = !restart;
      menuButton.hidden = !menu;
      options.hidden = !choose;
      panelStats.replaceChildren();
      (stats || []).forEach(([label, value]) => {
        const item = document.createElement('div');
        const term = document.createElement('dt');
        const detail = document.createElement('dd');
        term.textContent = label;
        detail.textContent = value;
        item.append(term, detail);
        panelStats.append(item);
      });
      panelStats.hidden = !stats;
      if (choose) updateMenuText();
      panel.hidden = false;
      primaryButton.focus({ preventScroll: true });
    }

    function hidePanel() {
      panel.hidden = true;
      canvas.focus({ preventScroll: true });
    }

    function showMenu() {
      clearTimeout(endTimer);
      startDemo();
      setState('menu');
      showPanel({ title: 'Billar', text: '', primary: 'Jugar', choose: true });
      requestFrame();
    }

    function startDemo() {
      clearTimeout(demoTimer);
      game = createGame({ demo: true });
      accumulator = 0;
    }

    function startGame() {
      audio.unlock();
      const choice = getChoice();
      const record = readRecord();
      record.last = choice;
      writeRecord(record);
      game = createGame(choice);
      clearTimeout(endTimer);
      clearTimeout(demoTimer);
      endTimer = 0;
      accumulator = 0;
      keys.clear();
      setState('playing');
      hidePanel();
      lastHud = '';
      updateHud();
      showToast(coarsePointerQuery.matches
        ? 'Saca tú: toca la cabecera para colocar la blanca y arrastra desde ella hacia atrás'
        : 'Saca tú: coloca la blanca en la cabecera y arrastra desde ella hacia atrás', 5);
      requestFrame();
    }

    function pauseGame() {
      if (state !== 'playing' || game.phase === 'over') return;
      setState('paused');
      keys.clear();
      showPanel({
        title: 'Pausa',
        text: 'Pulsa Esc para seguir jugando.',
        primary: 'Continuar',
        restart: true,
        menu: true
      });
    }

    function resumeGame() {
      audio.unlock();
      setState('playing');
      hidePanel();
      requestFrame();
    }

    function finishGame() {
      const won = game.winner === 0;
      const isRecord = saveResult(won);
      const reason = game.overReason;
      let title;
      let text;
      if (game.mode === 'solo') {
        title = won ? '¡Mesa limpia!' : 'La negra ha entrado antes de tiempo';
        text = won
          ? (isRecord ? '¡Nuevo récord!' : describeRecord({ mode: 'solo' }))
          : (reason === 'black-foul' ? 'La negra entró con falta: hay que meterla la última y sin falta.' : 'La negra va la última. Inténtalo otra vez.');
      } else {
        const humanShot = game.shot && game.shot.player === 0;
        title = won ? '¡Has ganado!' : 'Gana la CPU';
        if (reason === 'black') text = won ? 'Has metido la negra.' : 'La CPU ha metido la negra.';
        else text = humanShot ? 'Has metido la negra antes de tiempo.' : 'La CPU ha metido la negra antes de tiempo.';
        text += ` ${describeRecord({ mode: 'cpu', level: game.level })}`;
      }
      const stats = game.mode === 'solo'
        ? [['Tiros', String(game.shots[0])], ['Faltas', String(game.fouls[0])], ['Tiempo', formatTime(game.endTime)]]
        : [['Tiros', String(game.shots[0])], ['Metidas', String(game.potted[0])], ['Faltas', String(game.fouls[0])], ['Tiempo', formatTime(game.endTime)]];
      setState('ended');
      toast.classList.remove('is-visible');
      showPanel({ title, text, primary: 'Jugar otra vez', menu: true, stats });
    }

    function handlePrimary() {
      if (state === 'paused') resumeGame();
      else if (state !== 'playing') startGame();
    }

    /* --- Controles --- */

    function canAim() {
      return state === 'playing' && game.canAim();
    }

    function cancelAim() {
      if (aim.pointerId !== null && canvas.hasPointerCapture && canvas.hasPointerCapture(aim.pointerId)) {
        canvas.releasePointerCapture(aim.pointerId);
      }
      aim.source = null;
      aim.pointerId = null;
      placing.pointerId = null;
    }

    function tablePoint(event) {
      const bounds = canvas.getBoundingClientRect();
      return renderer.toTable(event.clientX - bounds.left, event.clientY - bounds.top);
    }

    function isOnCue(point) {
      const cue = game.balls[0];
      const reach = Math.max(TABLE.ballRadius * 1.7, 24 / renderer.view.scale);
      return cue.state === 'table' && Math.hypot(point.x - cue.x, point.y - cue.y) <= reach;
    }

    // Vector de tiro: de donde está el puntero hacia la blanca.
    function pointerAim() {
      const cue = game.balls[0];
      const dx = cue.x - aim.x;
      const dy = cue.y - aim.y;
      const distance = Math.hypot(dx, dy);
      return { angle: Math.atan2(dy, dx), pull: Math.min(distance, PULL_MAX), distance };
    }

    function currentAim() {
      if (aim.source === 'pointer') {
        const { angle, pull, distance } = pointerAim();
        return distance > 4 ? { angle, pull } : null;
      }
      if (aim.source === 'keys') return { angle: aim.angle, pull: aim.power * PULL_MAX };
      return null;
    }

    function shoot(angle, power) {
      if (game.shoot(angle, power)) cancelAim();
    }

    // Al empezar con el teclado, apunta a la bola propia más cercana.
    function startKeyAim() {
      if (aim.source === 'keys') return;
      const cue = game.balls[0];
      const targets = game.legalTargets(game.turn).map(id => game.balls[id]);
      const nearest = targets.reduce((best, ball) => (!best || Math.hypot(ball.x - cue.x, ball.y - cue.y) < Math.hypot(best.x - cue.x, best.y - cue.y) ? ball : best), null);
      aim.angle = nearest ? Math.atan2(nearest.y - cue.y, nearest.x - cue.x) : 0;
      aim.power = 0.5;
      aim.source = 'keys';
    }

    function updateKeys(dt) {
      if (!canAim()) return;
      const fine = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const turn = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
      const push = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
      if (aim.source === 'keys') {
        aim.angle += turn * dt * (fine ? 0.12 : 1.1);
        aim.power = clamp(aim.power + push * dt * 0.55, 0.02, 1);
      }
      if (game.ballInHand && aim.source === null) {
        let x = 0;
        let y = 0;
        Object.entries(MOVE_KEYS).forEach(([code, [mx, my]]) => {
          if (keys.has(code)) {
            x += mx;
            y += my;
          }
        });
        if (x || y) {
          // Las teclas mueven la blanca en la dirección de la pantalla, aunque la mesa esté girada.
          const cue = game.balls[0];
          const here = renderer.toScreen(cue.x, cue.y);
          const speed = 320 * renderer.view.scale * dt;
          const target = renderer.toTable(here.x + x * speed, here.y + y * speed);
          game.placeCue(target.x, target.y);
        }
      }
    }

    function updateCursor(point) {
      let cursor = 'default';
      if (aim.source === 'pointer') cursor = 'grabbing';
      else if (placing.pointerId !== null) cursor = 'move';
      else if (canAim() && point) {
        if (isOnCue(point)) cursor = 'grab';
        else if (game.ballInHand && window.BillarCore.isInsideKitchen(point.x, point.y)) cursor = 'move';
      }
      if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
    }

    // Sigue el arrastre aunque el puntero salga del lienzo.
    function capturePointer(pointerId) {
      try {
        canvas.setPointerCapture(pointerId);
      } catch (error) {
        // Puntero ya liberado: el arrastre sigue mientras esté dentro del lienzo.
      }
    }

    function initControls() {
      canvas.addEventListener('pointerdown', event => {
        if (!canAim() || aim.source === 'pointer' || placing.pointerId !== null) return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        const point = tablePoint(event);
        if (isOnCue(point)) {
          event.preventDefault();
          aim.source = 'pointer';
          aim.pointerId = event.pointerId;
          aim.x = point.x;
          aim.y = point.y;
          capturePointer(event.pointerId);
        } else if (game.ballInHand && point.x <= TABLE.headX + TABLE.ballRadius) {
          event.preventDefault();
          aim.source = null;
          placing.pointerId = event.pointerId;
          capturePointer(event.pointerId);
          game.placeCue(point.x, point.y);
        }
        updateCursor(point);
      });

      canvas.addEventListener('pointermove', event => {
        const point = tablePoint(event);
        if (aim.source === 'pointer' && event.pointerId === aim.pointerId) {
          aim.x = point.x;
          aim.y = point.y;
        } else if (event.pointerId === placing.pointerId) {
          game.placeCue(point.x, point.y);
        }
        if (event.pointerType === 'mouse') updateCursor(point);
      });

      canvas.addEventListener('pointerup', event => {
        if (aim.source === 'pointer' && event.pointerId === aim.pointerId) {
          aim.x = tablePoint(event).x;
          aim.y = tablePoint(event).y;
          const { angle, pull } = pointerAim();
          // Soltar casi encima de la blanca cancela el tiro.
          if (pull >= PULL_MAX * 0.06) shoot(angle, pull / PULL_MAX);
          else cancelAim();
        } else if (event.pointerId === placing.pointerId) {
          placing.pointerId = null;
        }
        updateCursor(tablePoint(event));
      });

      canvas.addEventListener('pointercancel', event => {
        if (event.pointerId === aim.pointerId || event.pointerId === placing.pointerId) cancelAim();
      });

      // Clic derecho: cancela el tiro.
      canvas.addEventListener('contextmenu', event => {
        if (state !== 'playing') return;
        event.preventDefault();
        if (aim.source) cancelAim();
      });

      document.addEventListener('keydown', event => {
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.key === 'F11' && document.fullscreenElement === stage) {
          event.preventDefault();
          document.exitFullscreen();
          return;
        }
        if (event.key === 'Escape' && !event.repeat) {
          // Si el navegador usa Esc para salir de pantalla completa, ya ha pausado.
          if (performance.now() - lastFullscreenChange < 400) return;
          if (state === 'playing') {
            event.preventDefault();
            if (aim.source) cancelAim();
            else pauseGame();
          } else if (state === 'paused') {
            event.preventDefault();
            resumeGame();
          }
          return;
        }
        if (event.code === 'KeyM' && !event.repeat && (state === 'playing' || state === 'paused')) {
          toggleMuted();
          return;
        }
        if (state !== 'playing') return;
        if (AIM_KEYS.has(event.code)) {
          event.preventDefault();
          if (canAim() && aim.source !== 'pointer') startKeyAim();
          keys.add(event.code);
        } else if (MOVE_KEYS[event.code] || event.code.startsWith('Shift')) {
          keys.add(event.code);
        } else if ((event.code === 'Space' || event.code === 'Enter') && event.target === canvas) {
          event.preventDefault();
          if (!event.repeat && canAim() && aim.source === 'keys') shoot(aim.angle, aim.power);
        }
      });
      document.addEventListener('keyup', event => keys.delete(event.code));

      stage.querySelectorAll('input[name="billar-mode"], input[name="billar-level"]').forEach(input => {
        input.addEventListener('change', updateMenuText);
      });
      primaryButton.addEventListener('click', handlePrimary);
      restartButton.addEventListener('click', startGame);
      menuButton.addEventListener('click', showMenu);
      pauseButton.addEventListener('click', pauseGame);
      soundButton.addEventListener('click', () => {
        toggleMuted();
        if (state === 'playing') canvas.focus({ preventScroll: true });
      });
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
          // Chrome y Edge: permite que Esc siga siendo la tecla de pausa.
          if (navigator.keyboard && navigator.keyboard.lock) {
            navigator.keyboard.lock(['Escape']).catch(() => {});
          }
        }).catch(() => showToast('El navegador no permite la pantalla completa.', 4));
        if (state === 'playing') canvas.focus({ preventScroll: true });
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
          pauseGame();
        }
      });
    }

    /* --- HUD y avisos --- */

    function groupText(player) {
      const group = game.groups[player];
      const left = game.remainingFor(player);
      if (!group) return 'Mesa abierta';
      return left ? `${GROUP_NAMES[group]} · ${left}` : 'A por la negra';
    }

    function updateHud() {
      const solo = game.mode === 'solo';
      const turnLabel = game.turn === 0 ? 'Tú' : 'CPU';
      const values = [
        solo ? '' : `${turnLabel}${game.shotsLeft > 1 ? ' ×2' : ''}`,
        String(game.shots[0]),
        formatTime(game.endTime || game.time),
        solo ? String(game.remainingFor(0)) : '',
        solo ? '' : groupText(0),
        solo ? '' : groupText(1)
      ];
      const key = values.join('|') + solo;
      if (key === lastHud) return;
      lastHud = key;
      hud.turnItem.hidden = solo;
      hud.leftItem.hidden = !solo;
      hud.youItem.hidden = solo;
      hud.cpuItem.hidden = solo;
      hud.turn.textContent = values[0];
      hud.shots.textContent = values[1];
      hud.time.textContent = values[2];
      hud.left.textContent = values[3];
      hud.you.textContent = values[4];
      hud.cpu.textContent = values[5];
      stage.classList.toggle('is-cpu-turn', !solo && game.turn === 1);
    }

    function describeFoul(event) {
      const [human, cpu] = FOUL_TEXT[event.reason];
      if (game.mode === 'solo') {
        return `Falta: ${human}. +2 tiros${event.reason === 'scratch' ? '. Coloca la blanca en la cabecera' : ''}.`;
      }
      return event.player === 0
        ? `Falta: ${human}. La CPU tiene bola en mano y 2 tiros.`
        : `Falta de la CPU: ${cpu}. Tienes bola en mano y 2 tiros.`;
    }

    function handleEvents() {
      const live = state === 'playing';
      let message = null;
      for (const event of game.events) {
        if (!live) continue;
        if (event.type === 'hit') audio.hit(event);
        else if (event.type === 'cushion') audio.cushion(event);
        else if (event.type === 'pocket') audio.pocket(event);
        else if (event.type === 'shot') audio.cue(event);
        else if (event.type === 'foul') message = describeFoul(event);
        else if (event.type === 'respot') message = 'La negra ha entrado en el saque: vuelve a su sitio.';
        else if (event.type === 'group') {
          const own = game.groups[0];
          message = `Juegas con las ${own}; la CPU, con las ${game.groups[1]}.`;
        } else if (event.type === 'turn' && !message) {
          if (event.again) message = event.player === 0 ? 'Te queda otro tiro.' : 'La CPU tiene otro tiro.';
          else message = event.player === 0 ? 'Tu turno.' : 'Turno de la CPU.';
        } else if (event.type === 'over') {
          pauseButton.hidden = true;
          endTimer = setTimeout(finishGame, 1300);
        }
      }
      game.events.length = 0;
      if (message) showToast(message, 3.2);
    }

    /* --- Bucle --- */

    function needsFrames() {
      if (state === 'playing') return true;
      if (state === 'menu') return stageVisible && !reducedMotionQuery.matches;
      return false;
    }

    function requestFrame() {
      if (!frameRequest) {
        lastFrame = 0;
        frameRequest = requestAnimationFrame(frame);
      }
    }

    function frame(now) {
      frameRequest = 0;
      const elapsed = lastFrame ? (now - lastFrame) / 1000 : STEP;
      const dt = Math.min(elapsed, 0.08);
      lastFrame = now;
      if (state === 'playing' || state === 'menu') {
        updateKeys(dt);
        accumulator += dt;
        while (accumulator >= STEP) {
          game.step(STEP);
          accumulator -= STEP;
        }
      }
      handleEvents();
      // La demostración del menú vuelve a empezar al terminar.
      if (state === 'menu' && game.phase === 'over' && !demoTimer) {
        demoTimer = setTimeout(() => {
          demoTimer = 0;
          if (state === 'menu') startDemo();
        }, 2500);
      }
      const playing = state === 'playing';
      renderer.draw(game, {
        aim: playing ? currentAim() : null,
        hint: playing && canAim() && !aim.source && game.balls[0].state === 'table',
        kitchen: playing && game.phase === 'aim' && game.ballInHand && game.isHumanTurn(),
        showTray: state !== 'menu'
      }, dt);
      if (playing) updateHud();
      watchPerformance(elapsed);
      if (needsFrames()) frameRequest = requestAnimationFrame(frame);
    }

    // Si el equipo no llega a la fluidez, se baja la resolución interna.
    function watchPerformance(elapsed) {
      if (state !== 'playing' || maxRatio === 1) return;
      slowFrames = elapsed > 0.024 && elapsed < 0.2 ? slowFrames + 1 : Math.max(0, slowFrames - 0.5);
      if (slowFrames > 45) {
        maxRatio = 1;
        resize();
      }
    }

    function resize() {
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      if (!width || !height) return;
      renderer.resize(width, height, clamp(window.devicePixelRatio || 1, 1, maxRatio));
      renderer.draw(game, { showTray: state !== 'menu' }, 0);
    }

    function initVisibility() {
      new ResizeObserver(resize).observe(stage);
      window.addEventListener('blur', pauseGame);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) pauseGame();
      });
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(entries => {
          const ratio = entries[entries.length - 1].intersectionRatio;
          stageVisible = ratio > 0;
          if (ratio < 0.2) pauseGame();
          if (needsFrames()) requestFrame();
        }, { threshold: [0, 0.2, 0.5] }).observe(stage);
      }
    }

    initControls();
    soundButton.hidden = !audio.available;
    applyMuted();
    initFullscreen();
    resize();
    initVisibility();

    const last = readRecord().last;
    if (last) setChoice(last);
    setState('menu');
    showPanel({ title: 'Billar', text: '', primary: 'Jugar', choose: true });
    // En la carga, el foco no debe saltar al juego.
    if (document.activeElement === primaryButton) primaryButton.blur();
    requestFrame();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBillar);
  } else {
    initBillar();
  }
})();
