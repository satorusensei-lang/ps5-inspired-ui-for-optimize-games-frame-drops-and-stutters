/* ==========================================================================
   PlayStation 5 High-Fidelity Audio Synthesizer (Web Audio API)
   Style: "Crystal Glass" — clean glass bells, soft shimmer tails, airy noise
   ========================================================================== */

class PS5AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.soundEffectsEnabled = true;
    this.homeMusicEnabled = true;
  }

  setSoundEffects(enabled) {
    this.soundEffectsEnabled = Boolean(enabled);
  }

  setHomeMusic(enabled) {
    this.homeMusicEnabled = Boolean(enabled);
    if (!this.homeMusicEnabled) {
      this.stopAmbientDrone();
    } else if (!this.muted) {
      this.startAmbientDrone();
    }
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  // Crystal glass bell note: sine body + soft upper partials + fast glassy attack
  _glassBell(freq, startAt, opts = {}) {
    const {
      volume = 0.08,
      decay = 0.5,
      attack = 0.006,
      shimmer = true,
      detune = 0
    } = opts;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startAt);
    if (detune) osc.detune.setValueAtTime(detune, startAt);
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(volume, startAt + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + decay);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startAt);
    osc.stop(startAt + decay + 0.05);

    if (shimmer) {
      const partials = [
        { ratio: 2.01, vol: volume * 0.28, decay: decay * 0.7 },
        { ratio: 3.02, vol: volume * 0.12, decay: decay * 0.45 }
      ];
      partials.forEach((p) => {
        const pOsc = ctx.createOscillator();
        const pGain = ctx.createGain();
        pOsc.type = 'sine';
        pOsc.frequency.setValueAtTime(freq * p.ratio, startAt);
        pGain.gain.setValueAtTime(0.0001, startAt);
        pGain.gain.linearRampToValueAtTime(p.vol, startAt + attack);
        pGain.gain.exponentialRampToValueAtTime(0.0001, startAt + p.decay);
        pOsc.connect(pGain);
        pGain.connect(ctx.destination);
        pOsc.start(startAt);
        pOsc.stop(startAt + p.decay + 0.05);
      });
    }
  }

  // Glassy nav tick when scrolling games
  playNavTick() {
    if (this.muted || !this.soundEffectsEnabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    this._glassBell(1320, now, { volume: 0.055, decay: 0.09, shimmer: false });
    this._glassBell(880, now, { volume: 0.035, decay: 0.07, shimmer: false });
  }

  // Move tick alias for tabs and pickers
  playMoveTick() {
    this.playNavTick();
  }

  // Open chime for panels and modals
  playOpenChime() {
    if (this.muted || !this.soundEffectsEnabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    this._glassBell(880, now, { volume: 0.06, decay: 0.32 });
    this._glassBell(1318.51, now + 0.05, { volume: 0.05, decay: 0.4 });
  }

  // Soft airy whoosh when the selection settles on a new game
  playSwoosh() {
    if (this.muted || !this.soundEffectsEnabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const duration = 0.32;
    const frames = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, frames, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / frames);
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(3200, now + duration * 0.6);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.035, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    src.start(now);
    src.stop(now + duration + 0.02);
  }

  // Generic play sound dispatcher
  play(name = 'select') {
    if (this.muted) return;
    if (name === 'select') this.playSelectChime();
    else if (name === 'back') this.playBackCancel();
    else if (name === 'nav' || name === 'tick') this.playNavTick();
    else if (name === 'error') this.playErrorBeep();
    else this.playSelectChime();
  }

  // Navigation cursor tick alias for controller navigation
  playCursorTick() {
    this.playNavTick();
  }

  // Back chime alias
  playBackChime() {
    this.playBackCancel();
  }

  // Soft glass error beep (double low ping)
  playErrorBeep() {
    if (this.muted || !this.soundEffectsEnabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    this._glassBell(233.08, now, { volume: 0.07, decay: 0.16, shimmer: false });
    this._glassBell(196.0, now + 0.09, { volume: 0.07, decay: 0.2, shimmer: false });
  }

  // Bright crystal rising select chime
  playSelectChime() {
    if (this.muted || !this.soundEffectsEnabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const notes = [1046.5, 1318.51, 1567.98]; // C6, E6, G6

    notes.forEach((freq, idx) => {
      const startAt = now + idx * 0.035;
      this._glassBell(freq, startAt, {
        volume: 0.075 / (idx * 0.35 + 1),
        decay: 0.4 + idx * 0.06
      });
    });
  }

  // Soft descending glass back sound
  playBackCancel() {
    if (this.muted || !this.soundEffectsEnabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const notes = [987.77, 783.99, 587.33]; // B5, G5, D5

    notes.forEach((freq, idx) => {
      const startAt = now + idx * 0.032;
      this._glassBell(freq, startAt, {
        volume: 0.055 / (idx * 0.35 + 1),
        decay: 0.24
      });
    });
  }

  // Crystal shimmer trophy chime with low warm pad
  playTrophyChime() {
    if (this.muted || !this.soundEffectsEnabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const notes = [1174.66, 1479.98, 1760.0, 2349.32]; // D6, F#6, A6, D7

    notes.forEach((freq, idx) => {
      const startAt = now + idx * 0.055;
      this._glassBell(freq, startAt, {
        volume: 0.075 / (idx * 0.35 + 1),
        decay: 0.75 + idx * 0.05
      });
    });

    const pad = this.ctx.createOscillator();
    const padGain = this.ctx.createGain();
    pad.type = 'sine';
    pad.frequency.setValueAtTime(293.66, now); // D4
    padGain.gain.setValueAtTime(0.0001, now);
    padGain.gain.linearRampToValueAtTime(0.04, now + 0.15);
    padGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.3);
    pad.connect(padGain);
    padGain.connect(this.ctx.destination);
    pad.start(now);
    pad.stop(now + 1.35);
  }

  // Glass notification pop-in
  playNotificationChime() {
    if (this.muted || !this.soundEffectsEnabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    this._glassBell(1318.51, now, { volume: 0.06, decay: 0.3 });          // E6
    this._glassBell(1975.53, now + 0.055, { volume: 0.05, decay: 0.42 }); // B6
  }

  // Crystal startup chime (theme-tuned bell swell). Lands when the logo ignites.
  playBootChime(themeId = 'cosmos-gold') {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const chimeMap = {
      'cosmos-gold': [523.25, 783.99, 1046.5],        // C5 G5 C6
      'anniversary-retro': [523.25, 698.46, 1046.5],  // C5 F5 C6
      'playstation-blue': [493.88, 739.99, 987.77],   // B4 F#5 B5
      'spiderman-symbiote': [440.0, 659.25, 880.0],   // A4 E5 A5
      'astro-bot': [587.33, 880.0, 1174.66]           // D5 A5 D6
    };
    const notes = chimeMap[themeId] || chimeMap['cosmos-gold'];

    // Warm low swell under the glass tones
    const pad = this.ctx.createOscillator();
    const padGain = this.ctx.createGain();
    pad.type = 'sine';
    pad.frequency.setValueAtTime(notes[0] / 2, now);
    padGain.gain.setValueAtTime(0.0001, now);
    padGain.gain.linearRampToValueAtTime(0.05, now + 0.3);
    padGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.1);
    pad.connect(padGain);
    padGain.connect(this.ctx.destination);
    pad.start(now);
    pad.stop(now + 2.15);

    notes.forEach((freq, idx) => {
      const startAt = now + 0.05 + idx * 0.13;
      this._glassBell(freq, startAt, {
        volume: 0.07 / (idx * 0.4 + 1),
        decay: 1.9
      });
    });
  }

  // Signature PlayStation Boot Chords (theme-specific crystal synth)
  playBootChord(themeId = 'cosmos-gold') {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const ctx = this.ctx;

    const glassPad = (freqs, opts = {}) => {
      const {
        type = 'sine',
        filterStart = 900,
        filterPeak = 3600,
        filterEnd = 1200,
        maxGain = 0.07,
        swellsAt = 0.8,
        endsAt = 4.2
      } = opts;
      freqs.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(filterStart, now);
        filter.frequency.exponentialRampToValueAtTime(filterPeak, now + 1.1);
        filter.frequency.exponentialRampToValueAtTime(filterEnd, now + endsAt - 0.5);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(maxGain / (idx * 0.8 + 1), now + swellsAt);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + endsAt);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + endsAt + 0.1);
      });
    };

    if (themeId === 'anniversary-retro') {
      glassPad([130.81, 196.0, 261.63, 392.0], { type: 'triangle', maxGain: 0.075 });
      [523.25, 783.99, 1046.5, 1567.98].forEach((freq, idx) => {
        this._glassBell(freq, now + idx * 0.06, { volume: 0.06 / (idx * 0.4 + 1), decay: 3.6 });
      });
      return;
    }

    if (themeId === 'spiderman-symbiote') {
      glassPad([55.0, 110.0, 164.81, 220.0], { type: 'sawtooth', filterStart: 280, filterPeak: 1800, filterEnd: 360, maxGain: 0.085 });
      [440.0, 659.25, 880.0].forEach((freq, idx) => {
        this._glassBell(freq, now + idx * 0.08, { volume: 0.045 / (idx * 0.4 + 1), decay: 3.4, detune: -6 });
      });
      return;
    }

    if (themeId === 'astro-bot') {
      glassPad([130.81, 196.0, 261.63, 329.63], { maxGain: 0.06 });
      [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((freq, idx) => {
        this._glassBell(freq, now + idx * 0.045, { volume: 0.055 / (idx * 0.35 + 1), decay: 3.2 });
      });
      return;
    }

    if (themeId === 'playstation-blue') {
      glassPad([77.78, 155.56, 233.08, 311.13], { type: 'triangle', maxGain: 0.075 });
      [587.33, 783.99, 987.77].forEach((freq, idx) => {
        this._glassBell(freq, now + idx * 0.07, { volume: 0.05 / (idx * 0.4 + 1), decay: 3.6 });
      });
      return;
    }

    // Default: Cosmos Gold — glass pad over a G major 9 color
    glassPad([98.0, 146.83, 196.0, 246.94, 293.66], { maxGain: 0.075 });
    [587.33, 783.99, 987.77, 1174.66].forEach((freq, idx) => {
      this._glassBell(freq, now + idx * 0.07, { volume: 0.05 / (idx * 0.4 + 1), decay: 3.8 });
    });
  }

  // PS Button Quick Menu Chime (rising glass sweep)
  playControlCenterChime() {
    if (this.muted || !this.soundEffectsEnabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(659.25, now);
    osc.frequency.exponentialRampToValueAtTime(1318.51, now + 0.12);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.07, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + 0.27);
  }

  // Soft crystalline ambient background drone loop
  startAmbientDrone() {
    if (this.muted || !this.homeMusicEnabled || this.dronePlaying) return;
    this.init();
    if (!this.ctx) return;

    try {
      this.droneGain = this.ctx.createGain();
      this.droneGain.gain.setValueAtTime(0.001, this.ctx.currentTime);
      this.droneGain.gain.exponentialRampToValueAtTime(0.022, this.ctx.currentTime + 3.0);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520, this.ctx.currentTime);

      const droneNotes = [73.42, 110.0, 146.83, 220.0, 293.66];
      this.droneOscs = droneNotes.map((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
        osc.detune.setValueAtTime((i - 2) * 3, this.ctx.currentTime);

        const oscGain = this.ctx.createGain();
        oscGain.gain.setValueAtTime(0.16 / (i + 1), this.ctx.currentTime);

        osc.connect(oscGain);
        oscGain.connect(filter);
        osc.start();
        return osc;
      });

      filter.connect(this.droneGain);
      this.droneGain.connect(this.ctx.destination);
      this.dronePlaying = true;
    } catch (e) {
      console.warn('[PS5 Audio] Drone init:', e);
    }
  }

  stopAmbientDrone() {
    if (!this.dronePlaying || !this.droneGain) return;
    try {
      this.droneGain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 1.2);
      setTimeout(() => {
        if (this.droneOscs) {
          this.droneOscs.forEach(o => {
            try { o.stop(); } catch (e) {}
          });
          this.droneOscs = [];
        }
        this.dronePlaying = false;
      }, 1300);
    } catch (e) {
      this.dronePlaying = false;
    }
  }

  // Atmospheric crystal motif on game hover
  playGameAmbience(gameId) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    let notes = [523.25, 659.25, 783.99, 1046.5];
    let waveType = 'sine';

    if (gameId === 'spiderman-2' || (gameId && gameId.includes('spider'))) {
      notes = [220.0, 329.63, 440.0, 523.25, 659.25];
      waveType = 'triangle';
    } else if (gameId === 'black-myth-wukong' || (gameId && gameId.includes('wukong'))) {
      notes = [293.66, 392.0, 440.0, 587.33, 783.99];
      waveType = 'sine';
    } else if (gameId === 'gow-ragnarok' || (gameId && gameId.includes('gow'))) {
      notes = [146.83, 220.0, 261.63, 329.63];
      waveType = 'triangle';
    } else if (gameId === 'elden-ring' || (gameId && gameId.includes('elden'))) {
      notes = [196.0, 293.66, 370.0, 440.0, 587.33];
      waveType = 'triangle';
    } else if (gameId === 'astro-bot' || (gameId && gameId.includes('astro'))) {
      notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
      waveType = 'sine';
    } else if (gameId === 'ps-explore') {
      notes = [349.23, 440.0, 523.25, 698.46];
      waveType = 'sine';
    } else if (gameId === 'ps-store') {
      notes = [261.63, 392.0, 523.25, 659.25];
      waveType = 'sine';
    } else if (gameId && (gameId.includes('forza') || gameId.includes('2483190') || gameId.includes('1551360') || gameId.includes('2440510'))) {
      notes = [392.0, 493.88, 587.33, 783.99, 987.77];
      waveType = 'sine';
    } else if (gameId && (gameId.includes('tsushima') || gameId.includes('ghost'))) {
      notes = [293.66, 349.23, 440.0, 523.25, 587.33];
      waveType = 'sine';
    }

    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();

      osc.type = waveType;
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(2400, now + 0.6);
      filter.frequency.exponentialRampToValueAtTime(700, now + 2.2);

      gain.gain.setValueAtTime(0.001, now + idx * 0.08);
      gain.gain.linearRampToValueAtTime(0.028 / (idx * 0.3 + 1), now + idx * 0.08 + 0.3);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 2.5);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 2.6);
    });
  }

  suspendForGameplay() {
    this.stopAmbientDrone();
    if (this.ctx && this.ctx.state === 'running') {
      try { this.ctx.suspend(); } catch (e) {}
    }
  }

  resumeFromGameplay() {
    if (this.ctx && this.ctx.state === 'suspended') {
      try { this.ctx.resume(); } catch (e) {}
    }
    if (!this.muted && this.homeMusicEnabled && !this.dronePlaying) {
      this.startAmbientDrone();
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopAmbientDrone();
    } else {
      this.startAmbientDrone();
    }
    return this.muted;
  }
}

export const ps5Audio = new PS5AudioEngine();
