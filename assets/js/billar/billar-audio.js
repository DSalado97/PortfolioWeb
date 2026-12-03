/**
 * Billar: sonidos generados con Web Audio (sin archivos).
 *
 * - Choque de bolas: un «toc» breve y brillante, como el de las bolas de resina.
 * - Banda: un golpe sordo y grave.
 * - Tronera: un «clonc» de madera y la bola que rueda por dentro.
 * - Taco: un golpe seco y suave.
 * Todo pasa por un compresor y una reverberación corta de sala.
 */
(function (root) {
  'use strict';

  const MAX_VOICES = 14;
  const HIT_GAP = 0.012;
  const VOLUME = 0.85;

  const level = (speed, full) => Math.min(1, Math.pow(Math.max(0, speed) / full, 0.75));

  function createNoise(context, seconds) {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  // Respuesta de una sala pequeña: ruido que se apaga en unos 0,4 s.
  function createRoom(context) {
    const length = Math.ceil(context.sampleRate * 0.45);
    const buffer = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3.2);
      }
    }
    return buffer;
  }

  function tone(context, output, { type = 'sine', from, to, start, duration, volume, attack = 0.002 }) {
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

  // Programa cada sonido en cualquier contexto de audio (también sin conexión, para pruebas).
  const SOUNDS = {
    hit(context, output, noise, start, { speed }) {
      const volume = 0.08 + level(speed, 3200) * 0.5;
      const pitch = 1 + (Math.random() - 0.5) * 0.08;
      burst(context, output, noise, { start, duration: 0.012, volume: volume * 0.7, filter: 'highpass', frequency: 2400 });
      tone(context, output, { from: 2950 * pitch, start, duration: 0.05, volume });
      return tone(context, output, { from: 4350 * pitch, start, duration: 0.032, volume: volume * 0.45 });
    },

    cushion(context, output, noise, start, { speed }) {
      const volume = 0.06 + level(speed, 2600) * 0.4;
      burst(context, output, noise, { start, duration: 0.05, volume: volume * 0.6, filter: 'lowpass', frequency: 420 });
      return tone(context, output, { from: 120, to: 72, start, duration: 0.11, volume, attack: 0.004 });
    },

    pocket(context, output, noise, start, { speed }) {
      const volume = 0.22 + level(speed, 2000) * 0.25;
      tone(context, output, { type: 'triangle', from: 300, to: 220, start, duration: 0.16, volume: volume * 0.8, attack: 0.003 });
      tone(context, output, { from: 155, to: 120, start, duration: 0.2, volume, attack: 0.004 });
      burst(context, output, noise, { start, duration: 0.03, volume: volume * 0.4, filter: 'bandpass', frequency: 900, q: 2 });
      // La bola rueda y choca un par de veces dentro de la tronera.
      [0.09, 0.16, 0.21].forEach((delay, index) => {
        const soft = volume * (0.38 - index * 0.1);
        tone(context, output, { type: 'triangle', from: 260 - index * 18, to: 210, start: start + delay, duration: 0.07, volume: soft });
      });
      return tone(context, output, { from: 190, start: start + 0.21, duration: 0.09, volume: volume * 0.12 });
    },

    cue(context, output, noise, start, { power }) {
      const volume = 0.06 + Math.min(1, power) * 0.3;
      burst(context, output, noise, { start, duration: 0.02, volume: volume * 0.8, filter: 'bandpass', frequency: 1700, q: 1.4 });
      return tone(context, output, { from: 820, to: 600, start, duration: 0.04, volume: volume * 0.6 });
    }
  };

  function createAudio() {
    const AudioContextClass = root.AudioContext || root.webkitAudioContext;
    let context = null;
    let output = null;
    let noise = null;
    let muted = false;
    let lastHit = -1;
    let voices = 0;

    function buildOutput() {
      output = context.createGain();
      output.gain.value = muted ? 0 : VOLUME;
      noise = createNoise(context, 1);

      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.ratio.value = 5;

      const reverb = context.createConvolver();
      const wet = context.createGain();
      reverb.buffer = createRoom(context);
      wet.gain.value = 0.14;

      output.connect(compressor);
      output.connect(reverb).connect(wet).connect(compressor);
      compressor.connect(context.destination);
    }

    function play(name, options) {
      if (muted || !context || context.state !== 'running') return;
      if (voices >= MAX_VOICES) return;
      let start = context.currentTime;
      if (name === 'hit') {
        // En el saque hay muchos choques a la vez: se escalonan un poco en lugar de sumarse.
        start = Math.max(start, lastHit + HIT_GAP);
        if (start - context.currentTime > 0.08) return;
        lastHit = start;
      }
      voices++;
      SOUNDS[name](context, output, noise, start, options).addEventListener('ended', () => {
        voices--;
      });
    }

    return {
      available: Boolean(AudioContextClass),

      // Los navegadores solo permiten sonido tras un gesto: se llama al pulsar «Jugar».
      unlock() {
        if (!AudioContextClass) return;
        try {
          if (!context) {
            context = new AudioContextClass();
            buildOutput();
          }
          if (context.state === 'suspended') context.resume().catch(() => {});
        } catch (error) {
          // Sin salida de audio: el juego sigue en silencio.
          context = null;
        }
      },

      setMuted(value) {
        muted = value;
        if (output) output.gain.setTargetAtTime(muted ? 0 : VOLUME, context.currentTime, 0.015);
      },

      hit: options => play('hit', options),
      cushion: options => play('cushion', options),
      pocket: options => play('pocket', options),
      cue: options => play('cue', options)
    };
  }

  root.BillarAudio = { createAudio, SOUNDS };
})(typeof self !== 'undefined' ? self : this);
