// js/sounds.js : effets sonores de l'écran de jeu, fabriqués par le navigateur (Web Audio).
// ---------------------------------------------------------------------------
// Aucun fichier à télécharger. Désactivables dans les paramètres (« Effets sonores »)
// ou avec la touche M. Le navigateur n'autorise le son qu'après un premier clic / une touche
// sur la page : c'est toujours le cas avant le début d'une partie.
// ---------------------------------------------------------------------------
'use strict';

const Sfx = (() => {
    let ctx = null, master = null;
    let enabled = true, volume = 0.7;
    const lastPlayed = {};

    function audio() {
        if (!ctx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            ctx = new AC();
            master = ctx.createGain();
            master.gain.value = volume;
            master.connect(ctx.destination);
        }
        if (ctx.state === 'suspended') ctx.resume().catch(() => { });
        return ctx;
    }

    // Débloque l'audio au premier geste de l'utilisateur. iOS (Safari) exige en plus qu'un son
    // parte pendant le geste lui-même (touchend) : on joue un son muet d'un échantillon.
    let unlocked = false;
    function unlock() {
        if (!enabled) return;
        const a = audio();
        if (!a || unlocked) return;
        try {
            const src = a.createBufferSource();
            src.buffer = a.createBuffer(1, 1, 22050);
            src.connect(a.destination);
            src.start(0);
            if (a.state === 'running') unlocked = true;
        } catch (e) { }
    }
    ['pointerdown', 'touchend', 'keydown', 'click'].forEach(t => window.addEventListener(t, unlock, { capture: true, passive: true }));

    // Une note : fréquence (Hz), début (s après maintenant), durée (s), forme, volume, glissando
    function tone(f, start, dur, type = 'sine', gain = 0.25, slideTo = null) {
        const a = audio();
        if (!a) return;
        const t0 = a.currentTime + start;
        const o = a.createOscillator();
        const g = a.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f, t0);
        if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        o.connect(g).connect(master);
        o.start(t0);
        o.stop(t0 + dur + 0.05);
    }

    function noise(start, dur, gain = 0.15, from = 2000, to = 300) {
        const a = audio();
        if (!a) return;
        const t0 = a.currentTime + start;
        const len = Math.max(1, Math.floor(a.sampleRate * dur));
        const buf = a.createBuffer(1, len, a.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        const src = a.createBufferSource();
        src.buffer = buf;
        const f = a.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.setValueAtTime(from, t0);
        f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
        const g = a.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(gain, t0 + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        src.connect(f).connect(g).connect(master);
        src.start(t0);
    }

    const SOUNDS = {
        // Une équipe rejoint la partie
        join: () => { tone(880, 0, 0.12, 'sine', 0.15); tone(1320, 0.08, 0.18, 'sine', 0.12); },
        // Buzz
        buzz: () => { tone(220, 0, 0.35, 'square', 0.18, 180); tone(330, 0, 0.35, 'sawtooth', 0.08, 260); },
        // Bonne réponse
        correct: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.08, 0.3, 'triangle', 0.22)); },
        // Mauvaise réponse
        wrong: () => { tone(200, 0, 0.25, 'sawtooth', 0.16, 150); tone(150, 0.22, 0.4, 'sawtooth', 0.16, 100); },
        // Dernières secondes du minuteur
        tick: () => tone(1000, 0, 0.05, 'square', 0.07),
        // Temps écoulé
        timeup: () => { tone(440, 0, 0.6, 'sine', 0.2, 220); tone(554, 0, 0.6, 'sine', 0.1, 277); },
        // Réponse révélée
        reveal: () => { tone(660, 0, 0.18, 'sine', 0.14); tone(990, 0.1, 0.3, 'sine', 0.12); },
        // Nouvelle manche, transition
        whoosh: () => noise(0, 0.6, 0.18, 300, 3000),
        // Réponse reçue d'un téléphone (questions simultanées)
        answer: () => tone(1500, 0, 0.06, 'sine', 0.08),
        // Joker utilisé
        joker: () => { [784, 988, 1175].forEach((f, i) => tone(f, i * 0.06, 0.2, 'square', 0.1)); },
        // Question bonus
        bonus: () => { [523, 784, 1047, 1568].forEach((f, i) => tone(f, i * 0.07, 0.25, 'triangle', 0.18)); },
        // Réaction d'un joueur
        pop: () => tone(700, 0, 0.08, 'sine', 0.06, 1200),
        // Podium
        fanfare: () => {
            const notes = [[523, 0], [659, 0.15], [784, 0.3], [1047, 0.45], [784, 0.7], [1047, 0.85]];
            notes.forEach(([f, t]) => { tone(f, t, 0.35, 'triangle', 0.2); tone(f / 2, t, 0.35, 'sine', 0.1); });
            tone(1047, 1.05, 0.9, 'triangle', 0.22);
            noise(1.0, 0.8, 0.08, 4000, 1500);
        },
        // Pause
        pause: () => { tone(523, 0, 0.3, 'sine', 0.15); tone(392, 0.2, 0.5, 'sine', 0.15); }
    };

    return {
        configure(on, vol) {
            enabled = !!on;
            volume = Math.max(0, Math.min(1, (Number(vol) || 0) / 100));
            if (master) master.gain.value = volume;
        },
        isEnabled: () => enabled,
        // Même son à moins de 80 ms d'intervalle : ignoré (évite les doublons)
        play(name) {
            if (!enabled || !SOUNDS[name]) return;
            const now = performance.now();
            if (lastPlayed[name] && now - lastPlayed[name] < 80) return;
            lastPlayed[name] = now;
            try { SOUNDS[name](); } catch (e) { /* audio indisponible : tant pis */ }
        }
    };
})();
