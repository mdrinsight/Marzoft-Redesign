/**
 * MARZOFT Signature Spatial Crystal Acoustic Engine
 * 100% original real-time Web Audio synthesis across every element, card, form, dashboard, modal, and scroll pane.
 * Unified "Liquid Pearl" acoustic palette (420Hz–1.78kHz): soft, cohesive, warm frosted-glass feel
 * with zero harsh highs, zero metallic clangs, and zero wooden knocks.
 */
(() => {
    const STORAGE_KEY = 'marzoft-sfx';
    const SCROLL_STORAGE_KEY = 'marzoft-sfx-scroll';

    const INTERACTIVE_EXPLICIT_SELECTOR = [
        'button',
        'a[href]',
        '[role="button"]',
        '[role="radio"]',
        '[role="tab"]',
        '[role="menuitem"]',
        '[role="option"]',
        '[role="switch"]',
        '[onclick]',
        '[tabindex]:not([tabindex="-1"])',
        'label',
        'summary',
        'input',
        'textarea',
        'select',
        '.faq-item',
        '.faq-header',
        '.faq-question',
        '.project-choice',
        '.project-goal',
        '.budget-segment',
        '.project-intro-trigger',
        '.mobile-pressable',
        '.nav-item',
        '.tab-btn',
        '.filter-btn',
        '.nav-profile',
        '.notification-bell',
        '.whatsapp-floating-cta',
        '[data-project-open]',
        '[data-auth-portal-open]',
        '[data-auth-portal-close]',
        '[data-review-open]',
        '[data-nav-project]',
        '[data-hidden-admin-trigger]',
        '[data-marzoft-dashboard-action]',
        '[data-dashboard-menu-action]',
        '[data-stage]'
    ].join(', ');

    const INTERACTIVE_CARD_SELECTOR = [
        '.process-step-item',
        '.process-visual-box',
        '.hero-exact-card-point',
        '.hero-exact-panel',
        '.approach-statement',
        '.approach-principles > div',
        '.decision-window',
        '.review-card',
        '.aw-card',
        '.aw-cta',
        '.aw-showcase',
        '.bento-card',
        '.service-card',
        '.inner-card',
        '.stat-card',
        '.metric-card',
        '.project-card',
        '.action-card',
        '.broadcast-item',
        '.notification-item',
        '.search-input-box',
        '.search-result',
        '.eyebrow-pill',
        '.step-pill',
        '.final-card-eyebrow',
        '.project-panel-kicker',
        '[class*="card"]'
    ].join(', ');

    const TEXT_ENTRY_SELECTOR = 'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]), textarea';

    // Subtle pitch steps inside the exact warm register of the typing sound (no musical xylophone jumps)
    const SELECTION_STEPS = [640, 665, 690, 715, 740];

    let audioCtx = null;
    let dryBus = null;
    let lastTriggerAt = 0;
    let lastKeyAt = 0;
    let lastKeydownAt = 0;
    let lastScrollTickAt = 0;
    let scrollDetentParity = 0;
    let scrollDistanceAcc = 0;
    const scrollPositions = new WeakMap();

    const readScrollRootPos = () => {
        const root = document.scrollingElement || document.documentElement || document.body;
        return {
            top: window.scrollY ?? root?.scrollTop ?? 0,
            left: window.scrollX ?? root?.scrollLeft ?? 0
        };
    };

    if (typeof document !== 'undefined' && typeof window !== 'undefined') {
        scrollPositions.set(document, readScrollRootPos());
    }

    const buildCurve = (damping = 4.0, attackRatio = 0.22) => {
        const size = 64;
        const curve = new Float32Array(size);
        for (let i = 0; i < size; i++) {
            const t = i / (size - 1);
            if (t < attackRatio) {
                const u = t / attackRatio;
                curve[i] = 0.5 * (1 - Math.cos(Math.PI * u));
            } else {
                const u = (t - attackRatio) / (1 - attackRatio);
                curve[i] = Math.exp(-damping * u) * (1 - u * 0.06);
            }
        }
        curve[0] = 0;
        curve[size - 1] = 0;
        return curve;
    };

    const CURVE_SOFT = buildCurve(4.2, 0.22);    // Pillowy-soft rounded taps & typing (18–34ms)
    const CURVE_PEARL = buildCurve(3.2, 0.16);   // Serene luminous blooms (45–240ms)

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

    const isScrollEnabled = () => {
        try {
            return localStorage.getItem(SCROLL_STORAGE_KEY) !== 'off';
        } catch {
            return true;
        }
    };

    const setScrollEnabled = (enabled) => {
        try {
            localStorage.setItem(SCROLL_STORAGE_KEY, enabled ? 'on' : 'off');
        } catch {
            // Preference stays active in memory if storage is blocked.
        }
        return isScrollEnabled();
    };

    const ensureContext = () => {
        if (typeof window === 'undefined') return null;
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;

        if (!audioCtx) {
            try {
                audioCtx = new Ctx();
            } catch {
                return null;
            }

            // Gentle sub-rumble clean (< 280Hz) so 540–830Hz tactile tones keep full even warmth
            const woodCut = audioCtx.createBiquadFilter();
            woodCut.type = 'highpass';
            woodCut.frequency.setValueAtTime(280, audioCtx.currentTime);
            woodCut.Q.setValueAtTime(0.5, audioCtx.currentTime);

            // Warm velvet ceiling (1200Hz) keeps every sound in the same silky matte-glass family as typing
            const velvetCeiling = audioCtx.createBiquadFilter();
            velvetCeiling.type = 'lowpass';
            velvetCeiling.frequency.setValueAtTime(1200, audioCtx.currentTime);
            velvetCeiling.Q.setValueAtTime(0.5, audioCtx.currentTime);

            const delayL = audioCtx.createDelay(0.1);
            delayL.delayTime.setValueAtTime(0.016, audioCtx.currentTime);
            const delayR = audioCtx.createDelay(0.1);
            delayR.delayTime.setValueAtTime(0.025, audioCtx.currentTime);

            const merger = audioCtx.createChannelMerger(2);
            const roomTone = audioCtx.createBiquadFilter();
            roomTone.type = 'lowpass';
            roomTone.frequency.setValueAtTime(1050, audioCtx.currentTime);

            const roomGain = audioCtx.createGain();
            roomGain.gain.setValueAtTime(0.1, audioCtx.currentTime);

            const limiter = audioCtx.createDynamicsCompressor();
            limiter.threshold.setValueAtTime(-11, audioCtx.currentTime);
            limiter.knee.setValueAtTime(18, audioCtx.currentTime);
            limiter.ratio.setValueAtTime(2.4, audioCtx.currentTime);
            limiter.attack.setValueAtTime(0.004, audioCtx.currentTime);
            limiter.release.setValueAtTime(0.1, audioCtx.currentTime);

            dryBus = audioCtx.createGain();
            dryBus.gain.setValueAtTime(0.98, audioCtx.currentTime);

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

    const tryResume = () => {
        const ctx = ensureContext();
        if (!ctx) return null;
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
        return ctx;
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

    const pearlNote = (ctx, start, dest, { freq, freqEnd = null, duration, gain, curve = CURVE_SOFT }) => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        const scale = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        if (freqEnd && freqEnd !== freq) {
            osc.frequency.exponentialRampToValueAtTime(Math.max(400, freqEnd), start + duration * 0.78);
        }

        scale.gain.setValueAtTime(gain, start);
        env.gain.value = 0;
        env.gain.setValueCurveAtTime(curve, start, duration);

        osc.connect(env);
        env.connect(scale);
        scale.connect(dest);

        osc.start(start);
        osc.stop(start + duration + 0.014);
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

    const jitter = (base, pct = 0.03) => base * (1 + (Math.random() * 2 - 1) * pct);

    const computeCoordsPan = (el, clientX = null) => {
        try {
            if (typeof window === 'undefined' || !window.innerWidth) return 0;
            let x = clientX;
            if (typeof x !== 'number' && el) {
                const rect = el.getBoundingClientRect();
                x = rect.left + rect.width * 0.5;
            }
            if (typeof x !== 'number') return 0;
            const norm = (x / window.innerWidth) * 2 - 1;
            return Math.max(-0.36, Math.min(0.36, norm * 0.36));
        } catch {
            return 0;
        }
    };

    const computeOptionIndex = (el) => {
        try {
            if (!el || !el.parentElement) return 0;
            const siblings = Array.from(el.parentElement.children).filter(
                (child) => child.matches('button, [role="radio"], [role="tab"], .process-step-item, .hero-exact-card-point, .review-card, .project-card, .approach-principles > div')
            );
            const idx = siblings.indexOf(el);
            return idx >= 0 ? idx : 0;
        } catch {
            return 0;
        }
    };

    const PROFILES = {
        // 1. Quiet Surface Touch (static text, background, non-control tap — same soft family, ultra-gentle)
        touch(ctx, now, meta) {
            const dest = routePan(ctx, meta.pan);
            pearlNote(ctx, now, dest, { freq: jitter(560, 0.02), duration: 0.015, gain: 0.095, curve: CURVE_SOFT });
            triggerVibration(3);
        },

        // 2. Soft Matte-Glass Click (buttons, links, nav — exact same clean tactile vibe as typing)
        tap(ctx, now, meta) {
            const dest = routePan(ctx, meta.pan);
            pearlNote(ctx, now, dest, { freq: jitter(760, 0.02), duration: 0.018, gain: 0.145, curve: CURVE_SOFT });
            triggerVibration(4);
        },

        // 3. Smooth Cushioned Card Touch (DISCOVER..LAUNCH, hero/review/dashboard cards — zero ding-dong)
        card(ctx, now, meta) {
            const base = SELECTION_STEPS[meta.index % SELECTION_STEPS.length] - 40;
            const dest = routePan(ctx, meta.pan);
            pearlNote(ctx, now, dest, { freq: jitter(base, 0.02), duration: 0.02, gain: 0.14, curve: CURVE_SOFT });
            triggerVibration(5);
        },

        // 4. Right-Click / Context Soft Dual-Tick
        context(ctx, now, meta) {
            const dest = routePan(ctx, meta.pan);
            pearlNote(ctx, now, dest, { freq: 720, duration: 0.015, gain: 0.12, curve: CURVE_SOFT });
            pearlNote(ctx, now + 0.022, dest, { freq: 580, duration: 0.018, gain: 0.11, curve: CURVE_SOFT });
            triggerVibration(5);
        },

        // 5. Tactile Option Notch (budget tray pills, project choices, goals, tabs — clean single notch)
        select(ctx, now, meta) {
            const freq = SELECTION_STEPS[meta.index % SELECTION_STEPS.length];
            const dest = routePan(ctx, meta.pan);
            pearlNote(ctx, now, dest, { freq, duration: 0.019, gain: 0.145, curve: CURVE_SOFT });
            triggerVibration(6);
        },

        // 6. Clean Dual-Tactile Confirm (Continue, Save my brief, Start a Project — crisp 42ms taptic double-tap, zero ding-dong)
        confirm(ctx, now, meta) {
            const dest = routePan(ctx, meta.pan);
            pearlNote(ctx, now, dest, { freq: 540, duration: 0.016, gain: 0.135, curve: CURVE_SOFT });
            pearlNote(ctx, now + 0.022, dest, { freq: 720, duration: 0.022, gain: 0.15, curve: CURVE_SOFT });
            triggerVibration(8);
        },

        // 7. Smooth Air Mode Switch (System / Light / Dark switcher)
        switch(ctx, now, meta) {
            const isDark = document.documentElement.classList.contains('dark');
            const dest = routePan(ctx, meta.pan);
            pearlNote(ctx, now, dest, {
                freq: isDark ? 760 : 620,
                freqEnd: isDark ? 620 : 760,
                duration: 0.024,
                gain: 0.14,
                curve: CURVE_SOFT
            });
            triggerVibration(6);
        },

        // 8. Soft Muted Release (Back / Close / Cancel)
        back(ctx, now, meta) {
            const dest = routePan(ctx, meta.pan);
            pearlNote(ctx, now, dest, { freq: 540, duration: 0.018, gain: 0.12, curve: CURVE_SOFT });
            triggerVibration(4);
        },

        // 9. Gentle Soft Expand (FAQ Accordion / Navigation Drawer / Notifications)
        expand(ctx, now, meta) {
            const dest = routePan(ctx, meta.pan);
            pearlNote(ctx, now, dest, { freq: 660, duration: 0.02, gain: 0.135, curve: CURVE_SOFT });
            triggerVibration(5);
        },

        // 10. Feather-Soft Form Entry Cushion (seamless with typing)
        focus(ctx, now, meta) {
            const dest = routePan(ctx, meta.pan);
            pearlNote(ctx, now, dest, { freq: 630, duration: 0.015, gain: 0.105, curve: CURVE_SOFT });
        },

        // 11. Silky Frosted-Glass Keystroke (signature soft typing feel)
        key(ctx, now, meta) {
            const dest = routePan(ctx, meta.pan);
            pearlNote(ctx, now, dest, { freq: jitter(830.61, 0.035), duration: 0.018, gain: 0.145, curve: CURVE_SOFT });
            triggerVibration(2);
        },

        // 12. Soft Cushioned Spacebar
        keySpace(ctx, now) {
            pearlNote(ctx, now, dryBus, { freq: jitter(659.25, 0.025), duration: 0.022, gain: 0.17, curve: CURVE_SOFT });
            triggerVibration(3);
        },

        // 13. Soft Muted Backspace / Delete
        keyDelete(ctx, now) {
            const dest = routePan(ctx, 0.12);
            pearlNote(ctx, now, dest, { freq: jitter(622.25, 0.025), duration: 0.019, gain: 0.15, curve: CURVE_SOFT });
            triggerVibration(2);
        },

        // 14. Soft Return / Enter Settle
        keyReturn(ctx, now) {
            const dest = routePan(ctx, 0.14);
            pearlNote(ctx, now, dest, { freq: 680, duration: 0.016, gain: 0.13, curve: CURVE_SOFT });
            pearlNote(ctx, now + 0.02, dest, { freq: 780, duration: 0.02, gain: 0.125, curve: CURVE_SOFT });
            triggerVibration(4);
        },

        // 15. Whisper Digital-Crown Scroll Droplet
        scroll(ctx, now) {
            scrollDetentParity = 1 - scrollDetentParity;
            const freq = scrollDetentParity ? 680 : 650;
            const pan = scrollDetentParity ? 0.08 : -0.08;
            const dest = routePan(ctx, pan);
            pearlNote(ctx, now, dest, { freq, duration: 0.014, gain: 0.075, curve: CURVE_SOFT });
        },

        // 16. Serene Final Completion Bloom (reserved solely for submission / auth success)
        success(ctx, now) {
            const destL = routePan(ctx, -0.14);
            const destR = routePan(ctx, 0.14);
            pearlNote(ctx, now, destL, { freq: 659.25, duration: 0.08, gain: 0.13, curve: CURVE_PEARL });
            pearlNote(ctx, now + 0.045, destR, { freq: 880.0, duration: 0.13, gain: 0.14, curve: CURVE_PEARL });
            triggerVibration([6, 26, 9]);
        }
    };

    const scheduleProfile = (ctx, kind, meta) => {
        const fn = PROFILES[kind] || PROFILES.tap;
        fn(ctx, ctx.currentTime + 0.008, meta);
    };

    const play = (kind = 'tap', meta = {}) => {
        if (!isEnabled()) return;
        if (kind === 'scroll' && !isScrollEnabled()) return;

        const nowMs = performance.now();

        if (kind === 'scroll') {
            if (nowMs - lastScrollTickAt < 105) return;
            lastScrollTickAt = nowMs;
        } else if (kind === 'key' || kind === 'keySpace' || kind === 'keyDelete' || kind === 'keyReturn') {
            if (nowMs - lastKeyAt < 18) return;
            lastKeyAt = nowMs;
        } else {
            if (nowMs - lastTriggerAt < 30) return;
            lastTriggerAt = nowMs;
        }

        const ctx = ensureContext();
        if (!ctx) return;

        const safeMeta = {
            pan: typeof meta.pan === 'number' ? meta.pan : 0,
            index: typeof meta.index === 'number' ? meta.index : 0
        };

        if (ctx.state === 'suspended') {
            ctx.resume()
                .then(() => {
                    if (ctx.state === 'running') {
                        scheduleProfile(ctx, kind, safeMeta);
                    }
                })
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
            el.matches('.project-back, .project-auth-back, [data-project-back], .modal-close, .close-btn, [data-auth-portal-close], [aria-label*="Close" i]')
        ) {
            return 'back';
        }

        if (
            el.matches('.faq-item, .faq-header, .faq-question, .past-menu-toggle, .marzoft-mobile-menu-control, .notification-bell, summary')
        ) {
            return 'expand';
        }

        if (
            el.matches('.budget-segment, .project-choice, .project-goal, [role="radio"], [role="tab"], .tab-btn, .filter-btn, [data-stage]')
        ) {
            return 'select';
        }

        if (
            el.matches('.project-next, .project-intro-cta, .past-nav-project, .google-auth-button, [type="submit"], .btn-primary, .cta-btn, [data-project-open], .aw-cta')
        ) {
            return 'confirm';
        }

        if (el.matches('input, textarea, select')) {
            return el.type === 'checkbox' || el.type === 'radio' ? 'select' : 'focus';
        }

        if (el.matches(INTERACTIVE_CARD_SELECTOR)) {
            return 'card';
        }

        if (el.matches('h1, h2, h3, h4, p, span, strong, em, small, img, svg, i, b')) {
            return 'touch';
        }

        return 'tap';
    };

    const resolveInteractiveTarget = (startNode) => {
        let node = startNode && startNode.nodeType === 1 ? startNode : startNode?.parentElement;
        let pointerFallback = null;
        let cardFallback = null;

        while (node && node !== document.body && node !== document.documentElement) {
            if (node.disabled || node.getAttribute?.('aria-disabled') === 'true') {
                return null;
            }
            if (node.matches?.(INTERACTIVE_EXPLICIT_SELECTOR)) {
                if (node.matches?.(INTERACTIVE_CARD_SELECTOR) && !cardFallback) {
                    cardFallback = node;
                } else {
                    return { el: node, kind: classifyTarget(node) };
                }
            }
            if (!cardFallback && node.matches?.(INTERACTIVE_CARD_SELECTOR)) {
                cardFallback = node;
            }
            if (!pointerFallback) {
                try {
                    if (window.getComputedStyle(node).cursor === 'pointer') {
                        pointerFallback = node;
                    }
                } catch {
                    // Ignore computed style failure on detached nodes.
                }
            }
            node = node.parentElement;
        }

        if (cardFallback) {
            return { el: cardFallback, kind: 'card' };
        }
        return pointerFallback ? { el: pointerFallback, kind: classifyTarget(pointerFallback) } : null;
    };

    ensureContext();
    const unlockEvents = ['pointerdown', 'pointerup', 'mousedown', 'touchstart', 'touchend', 'touchmove', 'click', 'contextmenu', 'keydown', 'wheel'];
    const handleUnlockGesture = () => {
        const ctx = tryResume();
        if (ctx && ctx.state === 'running') {
            unlockEvents.forEach((evt) => window.removeEventListener(evt, handleUnlockGesture, true));
        }
    };
    unlockEvents.forEach((evt) => window.addEventListener(evt, handleUnlockGesture, { passive: true, capture: true }));

    let lastPointerTime = 0;

    const getEventClientX = (event) => {
        if (typeof event.clientX === 'number') return event.clientX;
        const touch = event.touches?.[0] || event.changedTouches?.[0];
        return typeof touch?.clientX === 'number' ? touch.clientX : null;
    };

    const handlePointerOrClick = (event, source = 'pointer') => {
        const nowMs = performance.now();
        if (source === 'pointer' && nowMs - lastPointerTime < 85) return;
        if ((source === 'click' || source === 'context') && nowMs - lastPointerTime < 350) return;

        tryResume();
        lastPointerTime = nowMs;
        const clientX = getEventClientX(event);

        if (source === 'context' || event.button === 2) {
            play('context', { pan: computeCoordsPan(null, clientX) });
            return;
        }

        const resolved = resolveInteractiveTarget(event.target);
        if (resolved && resolved.kind) {
            play(resolved.kind, {
                pan: computeCoordsPan(resolved.el, clientX),
                index: (resolved.kind === 'select' || resolved.kind === 'card') ? computeOptionIndex(resolved.el) : 0
            });
            return;
        }

        const fallbackEl = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
        const fallbackKind = fallbackEl ? classifyTarget(fallbackEl) : 'touch';
        play(fallbackKind || 'touch', { pan: computeCoordsPan(fallbackEl, clientX) });
    };

    document.addEventListener('touchstart', (event) => handlePointerOrClick(event, 'pointer'), { passive: true, capture: true });
    document.addEventListener('pointerdown', (event) => handlePointerOrClick(event, 'pointer'), { passive: true, capture: true });
    document.addEventListener('contextmenu', (event) => handlePointerOrClick(event, 'context'), { passive: true, capture: true });
    document.addEventListener('click', (event) => handlePointerOrClick(event, 'click'), { passive: true, capture: true });

    document.addEventListener('keydown', (event) => {
        tryResume();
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
        const resolved = resolveInteractiveTarget(target);
        if (resolved && resolved.kind) {
            play(resolved.kind, {
                pan: computeCoordsPan(resolved.el),
                index: (resolved.kind === 'select' || resolved.kind === 'card') ? computeOptionIndex(resolved.el) : 0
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

    document.addEventListener('scroll', (event) => {
        if (document.hidden || !isEnabled() || !isScrollEnabled()) return;

        const rawTarget = event.target;
        const isRootTarget = !rawTarget || rawTarget === document || rawTarget === document.documentElement || rawTarget === document.body;
        const keyTarget = isRootTarget ? document : rawTarget;

        const pos = isRootTarget
            ? readScrollRootPos()
            : { top: rawTarget.scrollTop || 0, left: rawTarget.scrollLeft || 0 };

        const prev = scrollPositions.get(keyTarget) || { top: 0, left: 0 };
        scrollPositions.set(keyTarget, pos);

        const delta = Math.abs(pos.top - prev.top) + Math.abs(pos.left - prev.left);
        if (delta <= 0) return;

        scrollDistanceAcc += delta;
        if (scrollDistanceAcc >= 160 && performance.now() - lastScrollTickAt >= 105) {
            scrollDistanceAcc = 0;
            tryResume();
            play('scroll');
        }
    }, { passive: true, capture: true });

    window.marzoftSfx = {
        play,
        isEnabled,
        setEnabled,
        isScrollEnabled,
        setScrollEnabled
    };
})();
