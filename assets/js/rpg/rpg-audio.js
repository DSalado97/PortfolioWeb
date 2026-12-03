/**
 * RPG: sonidos generados con Web Audio (sin archivos).
 *
 * - Pasos: un roce corto de ruido filtrado, distinto según el terreno.
 * - Golpe y crítico: un impacto sordo con un chasquido metálico.
 * - Dados: unos clics de madera rodando.
 * - Monedas, subida de nivel (arpegio), logro, evento, derrota y los sonidos de los minijuegos.
 * Todo pasa por un compresor y una reverberación corta.
 */
(function (root) {
  'use strict';

  const MAX_VOICES = 16;
  const VOLUME = 0.8;

  function createNoise(context, seconds) {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function createRoom(context) {
    const length = Math.ceil(context.sampleRate * 0.6);
    const buffer = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.8);
    }
    return buffer;
  }

  function tone(context, output, { type = 'sine', from, to, start, duration, volume, attack = 0.004 }) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    if (to && to !== from) oscillator.frequency.exponentialRampToValueAtTime(to, start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(output);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
    return oscillator;
  }

  function burst(context, output, noise, { start, duration, volume, filter, frequency, q = 1 }) {
    const source = context.createBufferSource();
    const band = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = noise;
    band.type = filter;
    band.frequency.value = frequency;
    band.Q.value = q;
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(band).connect(gain).connect(output);
    source.start(start, Math.random() * 0.5);
    source.stop(start + duration + 0.02);
    return source;
  }

  // Notas de una escala pentatónica para los arpegios.
  const note = semitones => 440 * Math.pow(2, semitones / 12);

  const SOUNDS = {
    paso(context, output, noise, start, { terreno }) {
      const filtros = { agua: 900, bosque: 1500, colinas: 700, camino: 2200, prado: 1200 };
      burst(context, output, noise, { start, duration: 0.07, volume: 0.16, filter: 'bandpass', frequency: filtros[terreno] || 1200, q: 0.8 });
      return burst(context, output, noise, { start: start + 0.11, duration: 0.06, volume: 0.1, filter: 'bandpass', frequency: (filtros[terreno] || 1200) * 0.8, q: 0.8 });
    },

    golpe(context, output, noise, start, { critico }) {
      const volume = critico ? 0.55 : 0.4;
      burst(context, output, noise, { start, duration: 0.09, volume, filter: 'lowpass', frequency: 600 });
      tone(context, output, { from: 140, to: 60, start, duration: 0.16, volume: volume * 0.9 });
      if (critico) tone(context, output, { type: 'triangle', from: 1800, to: 1200, start: start + 0.01, duration: 0.18, volume: 0.16 });
      return tone(context, output, { type: 'square', from: 900, to: 500, start, duration: 0.04, volume: 0.05 });
    },

    fallo(context, output, noise, start) {
      return burst(context, output, noise, { start, duration: 0.18, volume: 0.12, filter: 'bandpass', frequency: 2600, q: 0.6 });
    },

    dados(context, output, noise, start) {
      let last = null;
      [0, 0.05, 0.11, 0.19, 0.3].forEach((delay, index) => {
        last = tone(context, output, { type: 'triangle', from: 1300 - index * 90, start: start + delay, duration: 0.035, volume: 0.12 - index * 0.015 });
        burst(context, output, noise, { start: start + delay, duration: 0.02, volume: 0.06, filter: 'highpass', frequency: 3000 });
      });
      return last;
    },

    monedas(context, output, noise, start) {
      tone(context, output, { type: 'triangle', from: 1975, start, duration: 0.12, volume: 0.14 });
      return tone(context, output, { type: 'triangle', from: 2637, start: start + 0.07, duration: 0.22, volume: 0.14 });
    },

    nivel(context, output, noise, start) {
      let last = null;
      [0, 4, 7, 12, 16].forEach((semitone, index) => {
        last = tone(context, output, { type: 'triangle', from: note(semitone + 3), start: start + index * 0.08, duration: 0.3, volume: 0.15 });
      });
      return last;
    },

    logro(context, output, noise, start) {
      tone(context, output, { from: note(10), start, duration: 0.5, volume: 0.12 });
      tone(context, output, { from: note(14), start: start + 0.1, duration: 0.5, volume: 0.12 });
      return tone(context, output, { from: note(17), start: start + 0.2, duration: 0.7, volume: 0.12 });
    },

    evento(context, output, noise, start) {
      tone(context, output, { type: 'triangle', from: note(-5), start, duration: 0.35, volume: 0.12 });
      return tone(context, output, { type: 'triangle', from: note(2), start: start + 0.14, duration: 0.45, volume: 0.1 });
    },

    combate(context, output, noise, start) {
      tone(context, output, { type: 'sawtooth', from: 110, to: 98, start, duration: 0.4, volume: 0.08 });
      return tone(context, output, { type: 'sawtooth', from: 165, to: 147, start: start + 0.12, duration: 0.4, volume: 0.07 });
    },

    derrota(context, output, noise, start) {
      tone(context, output, { type: 'triangle', from: note(-2), start, duration: 0.4, volume: 0.13 });
      tone(context, output, { type: 'triangle', from: note(-6), start: start + 0.3, duration: 0.4, volume: 0.13 });
      return tone(context, output, { type: 'triangle', from: note(-11), start: start + 0.6, duration: 0.8, volume: 0.13 });
    },

    victoria(context, output, noise, start) {
      tone(context, output, { type: 'triangle', from: note(3), start, duration: 0.18, volume: 0.13 });
      tone(context, output, { type: 'triangle', from: note(7), start: start + 0.12, duration: 0.18, volume: 0.13 });
      return tone(context, output, { type: 'triangle', from: note(10), start: start + 0.24, duration: 0.45, volume: 0.14 });
    },

    clic(context, output, noise, start) {
      return tone(context, output, { type: 'triangle', from: 900, to: 700, start, duration: 0.05, volume: 0.08 });
    },

    acierto(context, output, noise, start) {
      return tone(context, output, { type: 'triangle', from: 1320, to: 1760, start, duration: 0.09, volume: 0.12 });
    },

    error(context, output, noise, start) {
      return tone(context, output, { type: 'square', from: 220, to: 160, start, duration: 0.14, volume: 0.06 });
    },

    hacha(context, output, noise, start, { nota }) {
      burst(context, output, noise, { start, duration: 0.12, volume: 0.25 + 0.2 * nota, filter: 'bandpass', frequency: 500, q: 1.2 });
      return tone(context, output, { from: 180 + 120 * nota, to: 90, start, duration: 0.15, volume: 0.25 });
    },

    runa(context, output, noise, start, { i }) {
      return tone(context, output, { from: note([0, 3, 5, 7, 10, 12][i % 6]), start, duration: 0.32, volume: 0.13 });
    }
  };

  function createAudio() {
    const AudioContextClass = root.AudioContext || root.webkitAudioContext;
    let context = null;
    let output = null;
    let noise = null;
    let muted = false;
    let voices = 0;

    function buildOutput() {
      output = context.createGain();
      output.gain.value = muted ? 0 : VOLUME;
      noise = createNoise(context, 1);
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.ratio.value = 4;
      const reverb = context.createConvolver();
      const wet = context.createGain();
      reverb.buffer = createRoom(context);
      wet.gain.value = 0.16;
      output.connect(compressor);
      output.connect(reverb).connect(wet).connect(compressor);
      compressor.connect(context.destination);
    }

    function play(name, options = {}) {
      if (muted || !context || context.state !== 'running' || !SOUNDS[name]) return;
      if (voices >= MAX_VOICES) return;
      voices++;
      SOUNDS[name](context, output, noise, context.currentTime + 0.005, options).addEventListener('ended', () => {
        voices--;
      });
    }

    return {
      available: Boolean(AudioContextClass),

      // Los navegadores solo permiten sonido tras un gesto del jugador.
      unlock() {
        if (!AudioContextClass) return;
        try {
          if (!context) {
            context = new AudioContextClass();
            buildOutput();
          }
          if (context.state === 'suspended') context.resume().catch(() => {});
        } catch (error) {
          context = null;
        }
      },

      setMuted(value) {
        muted = value;
        if (output) output.gain.setTargetAtTime(muted ? 0 : VOLUME, context.currentTime, 0.015);
      },

      play
    };
  }

  root.RpgAudio = { createAudio, SOUNDS };
})(typeof self !== 'undefined' ? self : this);
