/**
 * MARZOFT Signature Spatial Crystal Acoustic Engine
 * 100% original real-time Web Audio synthesis (zero external audio samples, zero copyright restrictions).
 * Features:
 * - Physical quartz-glass modal resonators (clean 560Hz–2.6kHz window: zero woody door knocks, zero harsh glare)
 * - Cursor-aware stereo panning (sounds subtly emanate from where you click or tap on screen)
 * - Dual-delay stereo shimmer room for studio depth on headphones and laptop speakers
 * - Pentatonic harmonic progression across multi-option selectors (e.g. Budget Range tray)
 * - Organic per-character keystrokes & crackle-free digital-crown scroll ticks
 */
(() => {
    const STORAGE_KEY = 'marzoft-sfx';
    const INTERACTIVE_SELECTOR = [
        'button',
        'a[href]',
        '[role="button"]',
        '[role="radio"]',
        '[role="tab"]',
        'input',
        'textarea',
        'select',
        'summary',
        '.faq-item',
        '.faq-question',
        '.project-choice',
        '.project-goal',
        '.budget-segment',
        '.nav-item',
        '.tab-btn'
    ].join(', ');

    const TEXT_ENTRY_SELECTOR = 'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]), textarea';

    // Serene pentatonic crystal frequencies for sequential options (e.g. Budget Range tiers)
    const PENTATONIC_SCALE = [783.99, 880.0, 987.77, 1174.66, 1318.51]; // G5, A5, B5, D6, E6

    let audioCtx = null;
    let dryBus = null;
    let lastTriggerAt = 0;
    let lastKeyAt = 0;
    let lastKeydownAt = 0;
    let lastScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
    let scrollDistanceAcc = 0;
    let lastScrollTickAt = 0;
    let scrollDetentParity = 0;

    // Raised-cosine percussive curves (zero zero-crossing clicks, organic physical decay)
    const buildCurve = (damping = 5.5, attackRatio = 0.2) => {
        const size = 64;
        const curve = new Float32Array(size);
        for (let i = 0; i < size; i++) {
            const t = i / (size - 1);
            if (t < attackRatio) {
                const u = t / attackRatio;
                curve[i] = 0.5 * (1 - Math.cos(Math.PI * u));
            } else {
                const u = (t - attackRatio) / (1 - attackRatio);
                curve[i] = Math.exp(-damping * u) * (1 - u * 0.08);
            }
        }
        curve[0] = 0;
        curve[size - 1] = 0;
        return curve;
    };

    const CURVE_CRYSTAL = buildCurve(6.0, 0.2);   // 8–14ms tactile quartz-glass impulse
    const CURVE_PEARL = buildCurve(3.8, 0.14);    // 35–240ms luminous harmonic bloom

    const isEnabled = () => {
        try {
            return localStorage.getItem(STORAGE_KEY) !== 'off';
        } catch {
            return true;
        }
    };

    const setEnabled = (enabled) => {
        try {
            localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
        } catch {
            // Preference stays active in memory if storage is blocked.
        }
        return isEnabled();
    };

    const ensureContext = () => {
        if (typeof window === 'undefined') return null;
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;

        if (!audioCtx) {
            audioCtx = new Ctx();

            // 1. Clean low-cut: strips all hollow/boxy wooden door frequencies (< 560Hz)
            const woodCut = audioCtx.createBiquadFilter();
            woodCut.type = 'highpass';
            woodCut.frequency.setValueAtTime(560, audioCtx.currentTime);
            woodCut.Q.setValueAtTime(0.65, audioCtx.currentTime);

            // 2. Silky velvet ceiling: removes all shrill/sharp digital edges (> 2.55kHz)
            const velvetCeiling = audioCtx.createBiquadFilter();
            velvetCeiling.type = 'lowpass';
            velvetCeiling.frequency.setValueAtTime(2550, audioCtx.currentTime);
            velvetCeiling.Q.setValueAtTime(0.55, audioCtx.currentTime);

            // 3. Stereo micro-shimmer room (asymmetric L 21ms / R 34ms reflections)
            const delayL = audioCtx.createDelay(0.1);
            delayL.delayTime.setValueAtTime(0.021, audioCtx.currentTime);
            const delayR = audioCtx.createDelay(0.1);
            delayR.delayTime.setValueAtTime(0.034, audioCtx.currentTime);

            const merger = audioCtx.createChannelMerger(2);
            const roomTone = audioCtx.createBiquadFilter();
            roomTone.type = 'lowpass';
            roomTone.frequency.setValueAtTime(2100, audioCtx.currentTime);

            const roomGain = audioCtx.createGain();
            roomGain.gain.setValueAtTime(0.18, audioCtx.currentTime);

            const limiter = audioCtx.createDynamicsCompressor();
            limiter.threshold.setValueAtTime(-11, audioCtx.currentTime);
            limiter.knee.setValueAtTime(18, audioCtx.currentTime);
            limiter.ratio.setValueAtTime(2.5, audioCtx.currentTime);
            limiter.attack.setValueAtTime(0.004, audioCtx.currentTime);
            limiter.release.setValueAtTime(0.1, audioCtx.currentTime);

            dryBus = audioCtx.createGain();
            dryBus.gain.setValueAtTime(0.95, audioCtx.currentTime);

            dryBus.connect(woodCut);
            dryBus.connect(delayL);
            dryBus.connect(delayR);
            delayL.connect(merger, 0, 0);
            delayR.connect(merger, 0, 1);
            merger.connect(roomTone);
            roomTone.connect(roomGain);
            roomGain.connect(woodCut);

            woodCut.connect(velvetCeiling);
            velvetCeiling.connect(limiter);
            limiter.connect(audioCtx.destination);
        }

        return audioCtx;
    };

    const routePan = (ctx, pan = 0) => {
        if (typeof ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.01) {
            const panner = ctx.createStereoPanner();
            panner.pan.setValueAtTime(Math.max(-0.42, Math.min(0.42, pan)), ctx.currentTime);
            panner.connect(dryBus);
            return panner;
        }
        return dryBus;
    };

    /**
     * Plays a single physical quartz partial with optional smooth pitch glide and stereo pan.
     */
    const quartzPartial = (ctx, start, dest, { freq, freqEnd = null, duration, gain, curve = CURVE_CRYSTAL }) => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        const scale = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        if (freqEnd && freqEnd !== freq) {
            osc.frequency.exponentialRampToValueAtTime(Math.max(400, freqEnd), start + duration * 0.75);
        }

        scale.gain.setValueAtTime(gain, start);
        env.gain.value = 0;
        env.gain.setValueCurveAtTime(curve, start, duration);

        osc.connect(env);
        env.connect(scale);
        scale.connect(dest);

        osc.start(start);
        osc.stop(start + duration + 0.012);
    };

    /**
     * Synthesizes a multi-partial crystal strike:
     * fundamental + subtle 1.5x fifth + ultra-brief 2.756x real-quartz modal shimmer.
     */
    const crystalStrike = (ctx, start, pan, { freq, duration, gain, shimmer = 0.045, fifth = 0.05 }) => {
        const dest = routePan(ctx, pan);
        quartzPartial(ctx, start, dest, { freq, duration, gain, curve: duration > 0.025 ? CURVE_PEARL : CURVE_CRYSTAL });
        if (fifth > 0) {
            quartzPartial(ctx, start, dest, {
                freq: freq * 1.498,
                duration: Math.max(0.008, duration * 0.68),
                gain: gain * fifth * 2.4,
                curve: CURVE_CRYSTAL
            });
        }
        if (shimmer > 0) {
            quartzPartial(ctx, start, dest, {
                freq: Math.min(2500, freq * 2.15),
                duration: Math.max(0.006, duration * 0.45),
                gain: gain * shimmer * 3.0,
                curve: CURVE_CRYSTAL
            });
        }
    };

    const triggerVibration = (pattern) => {
        try {
            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                navigator.vibrate(pattern);
            }
        } catch {
            // Ignore unsupported vibration calls.
        }
    };

    const jitter = (base, pct = 0.038) => base * (1 + (Math.random() * 2 - 1) * pct);

    const computeElementPan = (el) => {
        try {
            if (!el || typeof window === 'undefined' || !window.innerWidth) return 0;
            const rect = el.getBoundingClientRect();
            const centerX = rect.left + rect.width * 0.5;
            const norm = (centerX / window.innerWidth) * 2 - 1; // -1 (left) to +1 (right)
            return Math.max(-0.36, Math.min(0.36, norm * 0.36));
        } catch {
            return 0;
        }
    };

    const computeOptionIndex = (el) => {
        try {
            if (!el || !el.parentElement) return 0;
            const siblings = Array.from(el.parentElement.children).filter(
                (child) => child.matches('button, [role="radio"], [role="tab"]')
            );
            const idx = siblings.indexOf(el);
            return idx >= 0 ? idx : 0;
        } catch {
            return 0;
        }
    };

    const PROFILES = {
        // 1. Spatial Polished Quartz Micro-Tap (buttons, links, nav items)
        tap(ctx, now, meta) {
            crystalStrike(ctx, now, meta.pan, { freq: 1046.5, duration: 0.012, gain: 0.19, fifth: 0.06, shimmer: 0.05 });
            triggerVibration(4);
        },

        // 2. Pentatonic Liquid-Crystal Selection (budget tray, chips, cards, tabs)
        select(ctx, now, meta) {
            const base = PENTATONIC_SCALE[meta.index % PENTATONIC_SCALE.length];
            const dest = routePan(ctx, meta.pan);
            quartzPartial(ctx, now, dest, { freq: base * 0.75, duration: 0.012, gain: 0.14, curve: CURVE_CRYSTAL });
            quartzPartial(ctx, now + 0.011, dest, { freq: base, duration: 0.042, gain: 0.18, curve: CURVE_PEARL });
            quartzPartial(ctx, now + 0.011, dest, { freq: base * 1.5, duration: 0.026, gain: 0.055, curve: CURVE_CRYSTAL });
            triggerVibration(6);
        },

        // 3. MARZOFT Lydian Crystal Pearl Chime (CTAs, Save my brief, Continue, Submit)
        confirm(ctx, now, meta) {
            const destL = routePan(ctx, Math.max(-0.36, meta.pan - 0.12));
            const destR = routePan(ctx, Math.min(0.36, meta.pan + 0.14));
            quartzPartial(ctx, now, destL, { freq: 987.77, duration: 0.014, gain: 0.13, curve: CURVE_CRYSTAL });
            quartzPartial(ctx, now + 0.018, destL, { freq: 783.99, duration: 0.105, gain: 0.15, curve: CURVE_PEARL });
            quartzPartial(ctx, now + 0.048, destR, { freq: 1174.66, duration: 0.18, gain: 0.17, curve: CURVE_PEARL });
            quartzPartial(ctx, now + 0.048, destR, { freq: 1479.98, duration: 0.14, gain: 0.06, curve: CURVE_PEARL });
            triggerVibration(9);
        },

        // 4. Stereo Air Mode Glide (System / Light / Dark switcher)
        switch(ctx, now, meta) {
            const isDark = document.documentElement.classList.contains('dark');
            const dest = routePan(ctx, meta.pan);
            quartzPartial(ctx, now, dest, {
                freq: isDark ? 1244.5 : 880.0,
                freqEnd: isDark ? 880.0 : 1244.5,
                duration: 0.052,
                gain: 0.16,
                curve: CURVE_PEARL
            });
            quartzPartial(ctx, now + 0.012, dest, {
                freq: isDark ? 1567.98 : 1318.51,
                duration: 0.036,
                gain: 0.05,
                curve: CURVE_PEARL
            });
            triggerVibration(6);
        },

        // 5. Soft Satin Glass Release (Back / Close / Cancel)
        back(ctx, now, meta) {
            const dest = routePan(ctx, meta.pan);
            quartzPartial(ctx, now, dest, { freq: 1046.5, freqEnd: 830.6, duration: 0.019, gain: 0.13, curve: CURVE_CRYSTAL });
            triggerVibration(4);
        },

        // 6. Gentle Airy Bloom (FAQ Accordion / Navigation Drawer)
        expand(ctx, now, meta) {
            const dest = routePan(ctx, meta.pan);
            quartzPartial(ctx, now, dest, { freq: 880.0, freqEnd: 1108.73, duration: 0.034, gain: 0.14, curve: CURVE_PEARL });
            triggerVibration(5);
        },

        // 7. Feather Quartz Focus (Input & Textarea focus)
        focus(ctx, now, meta) {
            crystalStrike(ctx, now, meta.pan, { freq: 1174.66, duration: 0.009, gain: 0.105, fifth: 0.04, shimmer: 0.04 });
        },

        // 8. Spatial Frosted-Glass Keystroke (subtle L/R cursor feel)
        key(ctx, now, meta) {
            const pitch = jitter(1100, 0.04);
            crystalStrike(ctx, now, meta.pan, { freq: pitch, duration: 0.009, gain: 0.12, fifth: 0.04, shimmer: 0.035 });
            triggerVibration(2);
        },

        // 9. Rounder Satin Glass Spacebar
        keySpace(ctx, now) {
            const pitch = jitter(785, 0.03);
            crystalStrike(ctx, now, 0, { freq: pitch, duration: 0.012, gain: 0.145, fifth: 0.05, shimmer: 0.03 });
            triggerVibration(3);
        },

        // 10. Delicate Backspace / Delete Glass Step
        keyDelete(ctx, now) {
            const pitch = jitter(690, 0.03);
            crystalStrike(ctx, now, 0.14, { freq: pitch, duration: 0.01, gain: 0.125, fifth: 0.03, shimmer: 0.02 });
            triggerVibration(2);
        },

        // 11. Subtle Return / Enter Glass Confirm
        keyReturn(ctx, now) {
            const dest = routePan(ctx, 0.16);
            quartzPartial(ctx, now, dest, { freq: 880.0, duration: 0.012, gain: 0.13, curve: CURVE_CRYSTAL });
            quartzPartial(ctx, now + 0.014, dest, { freq: 1174.66, duration: 0.028, gain: 0.11, curve: CURVE_PEARL });
            triggerVibration(4);
        },

        // 12. Silky Stereo Digital-Crown Scroll Tick (L/R alternating micro-sparkle)
        scroll(ctx, now) {
            scrollDetentParity = 1 - scrollDetentParity;
            const freq = scrollDetentParity ? 1318.51 : 1244.51;
            const pan = scrollDetentParity ? 0.08 : -0.08;
            crystalStrike(ctx, now, pan, { freq, duration: 0.008, gain: 0.072, fifth: 0.03, shimmer: 0.025 });
        },

        // 13. Signature MARZOFT Gmaj9#11 Stereo Completion Bloom
        success(ctx, now) {
            const destL = routePan(ctx, -0.18);
            const destR = routePan(ctx, 0.18);
            quartzPartial(ctx, now, destL, { freq: 783.99, duration: 0.13, gain: 0.14, curve: CURVE_PEARL });
            quartzPartial(ctx, now + 0.048, destR, { freq: 987.77, duration: 0.16, gain: 0.145, curve: CURVE_PEARL });
            quartzPartial(ctx, now + 0.095, destL, { freq: 1174.66, duration: 0.24, gain: 0.16, curve: CURVE_PEARL });
            quartzPartial(ctx, now + 0.115, destR, { freq: 1479.98, duration: 0.22, gain: 0.075, curve: CURVE_PEARL });
            triggerVibration([7, 28, 10]);
        }
    };

    const scheduleProfile = (ctx, kind, meta) => {
        const fn = PROFILES[kind] || PROFILES.tap;
        fn(ctx, ctx.currentTime + 0.008, meta);
    };

    const play = (kind = 'tap', meta = {}) => {
        if (!isEnabled()) return;
        const nowMs = performance.now();

        if (kind === 'scroll') {
            if (nowMs - lastScrollTickAt < 115) return;
            lastScrollTickAt = nowMs;
        } else if (kind === 'key' || kind === 'keySpace' || kind === 'keyDelete' || kind === 'keyReturn') {
            if (nowMs - lastKeyAt < 18) return;
            lastKeyAt = nowMs;
        } else {
            if (nowMs - lastTriggerAt < 32) return;
            lastTriggerAt = nowMs;
        }

        const ctx = ensureContext();
        if (!ctx) return;

        const safeMeta = {
            pan: typeof meta.pan === 'number' ? meta.pan : 0,
            index: typeof meta.index === 'number' ? meta.index : 0
        };

        if (ctx.state === 'suspended') {
            if (kind === 'scroll') return;
            ctx.resume()
                .then(() => scheduleProfile(ctx, kind, safeMeta))
                .catch(() => {});
            return;
        }
        scheduleProfile(ctx, kind, safeMeta);
    };

    const classifyTarget = (el) => {
        if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return null;

        if (
            el.id === 'themeToggle' ||
            el.id === 'marzoftMobileTheme' ||
            el.id === 'dashboardThemeToggle' ||
            el.id === 'adminThemeToggle' ||
            el.matches('[data-marzoft-dashboard-action="appearance"]')
        ) {
            return 'switch';
        }

        if (
            el.matches('.project-back, .project-auth-back, [data-project-back], .modal-close, .close-btn, [aria-label*="Close" i]')
        ) {
            return 'back';
        }

        if (
            el.matches('.faq-item, .faq-question, .past-menu-toggle, .marzoft-mobile-menu-control, summary')
        ) {
            return 'expand';
        }

        if (
            el.matches('.budget-segment, .project-choice, .project-goal, [role="radio"], [role="tab"], .tab-btn, .filter-btn')
        ) {
            return 'select';
        }

        if (
            el.matches('.project-next, .project-intro-cta, .past-nav-project, .google-auth-button, [type="submit"], .btn-primary, .cta-btn')
        ) {
            return 'confirm';
        }

        if (el.matches('input, textarea, select')) {
            return el.type === 'checkbox' || el.type === 'radio' ? 'select' : 'focus';
        }

        return 'tap';
    };

    const warmUp = () => {
        const ctx = ensureContext();
        if (ctx && ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
    };
    window.addEventListener('touchstart', warmUp, { once: true, passive: true });
    window.addEventListener('pointerdown', warmUp, { once: true, passive: true });
    window.addEventListener('keydown', warmUp, { once: true, passive: true });

    let lastPointerTime = 0;

    document.addEventListener('pointerdown', (event) => {
        if (event.button !== undefined && event.button !== 0) return;
        const target = event.target?.closest?.(INTERACTIVE_SELECTOR);
        const kind = classifyTarget(target);
        if (!kind) return;
        lastPointerTime = performance.now();
        play(kind, {
            pan: computeElementPan(target),
            index: kind === 'select' ? computeOptionIndex(target) : 0
        });
    }, { passive: true, capture: true });

    document.addEventListener('keydown', (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const target = event.target;

        if (target?.matches?.(TEXT_ENTRY_SELECTOR)) {
            if (target.readOnly || target.disabled) return;
            if (event.key === 'Unidentified' || event.keyCode === 229) return;

            const cursorRatio = typeof target.selectionStart === 'number'
                ? ((target.selectionStart % 24) / 24) * 0.24 - 0.12
                : 0;

            if (event.key === ' ') {
                lastKeydownAt = performance.now();
                play('keySpace');
            } else if (event.key === 'Backspace' || event.key === 'Delete') {
                lastKeydownAt = performance.now();
                play('keyDelete');
            } else if (event.key === 'Enter') {
                lastKeydownAt = performance.now();
                play('keyReturn');
            } else if (event.key && event.key.length === 1) {
                lastKeydownAt = performance.now();
                play('key', { pan: cursorRatio });
            }
            return;
        }

        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (performance.now() - lastPointerTime < 120) return;
        const interactive = target?.closest?.(INTERACTIVE_SELECTOR);
        const kind = classifyTarget(interactive);
        if (kind) {
            play(kind, {
                pan: computeElementPan(interactive),
                index: kind === 'select' ? computeOptionIndex(interactive) : 0
            });
        }
    }, { passive: true, capture: true });

    document.addEventListener('input', (event) => {
        const target = event.target;
        if (!target?.matches?.(TEXT_ENTRY_SELECTOR) || target.readOnly || target.disabled) return;
        if (performance.now() - lastKeydownAt < 45) return;

        const inputType = event.inputType || '';
        if (inputType.startsWith('delete')) {
            play('keyDelete');
        } else if (inputType === 'insertLineBreak') {
            play('keyReturn');
        } else if (event.data === ' ') {
            play('keySpace');
        } else {
            play('key');
        }
    }, { passive: true, capture: true });

    window.addEventListener('scroll', () => {
        const currentY = window.scrollY;
        const delta = Math.abs(currentY - lastScrollY);
        lastScrollY = currentY;

        if (document.hidden || !isEnabled() || !audioCtx || audioCtx.state !== 'running') {
            scrollDistanceAcc = 0;
            return;
        }

        scrollDistanceAcc += delta;
        if (scrollDistanceAcc >= 190 && performance.now() - lastScrollTickAt >= 115) {
            scrollDistanceAcc = 0;
            play('scroll');
        }
    }, { passive: true });

    window.marzoftSfx = {
        play,
        isEnabled,
        setEnabled
    };
})();
