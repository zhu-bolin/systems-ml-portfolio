// The HUD: the map, the camera, the marker, the fog, the cursor, the terminal and the frames they live in. One closure over one
// page: index.html holds the markup, styles/ the looks, data/site.ts what is on the map and what the shell can read. The parts are
// marked by "---- name ----" headings and share the state object, one rAF loop (addJob) and one clock.




function startHud() {
    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
    // the URL flags (?slow, ?still, ?boot, ?noboot, ?u, ?safe, ?cursor, ?demo=tour) and window.kc are for working on the page: dev builds only
    const DEV = false,
        Q = new URLSearchParams(DEV ? location.search : "");
    const STILL = Q.has("still");
    const DEMO = Q.get("demo") || "";
    const mm = (q) => (window.matchMedia ? window.matchMedia(q) : { matches: false });
    const RM = mm("(prefers-reduced-motion: reduce)"),
        FINE = mm("(hover: hover) and (pointer: fine)");
    const root = document.documentElement;
    const calm = () => STILL || RM.matches;
    if (calm()) root.classList.add("calm");
    const store = {
        get(k) {
            try {
                return window.sessionStorage.getItem(k);
            } catch (e) {
                return null;
            }
        },
        set(k, v) {
            try {
                window.sessionStorage.setItem(k, v);
            } catch (e) {
                /* private mode */
            }
        },
    };

    const app = $("#app"),
        stage = $("#stage"),
        world = $("#world"),
        svg = $("#roads"),
        nodesEl = $("#nodes"),
        hubEl = $("#hub"),
        monitor = $("#monitor");
    const pane = $("#pane"),
        panewrap = $("#panewrap"),
        player = $("#marker"),
        zone = $("#zone"),
        fogCv = $("#fog"),
        cmd = $("#cmd");
    const R = Math.round,
        lerp = (a, b, t) => a + (b - a) * t;
    // nav: restarting an animation needs the element's style worked out once without the class, nothing more. It used to read
    // el.offsetWidth, which also lays the whole page out, in the middle of a click or an arrival, once per restart. Reading a
    // computed value (getComputedStyle(el).animationName) brings the style up to date and stops there: no layout (but for what
    // the pane's container query needs of its own box), and nothing at all when the class was not on it.
    // restart(a, "x", b, "y") restarts several with one flush between taking the classes off and putting them back; inside
    // restartTogether(fn) every restart fn makes is held and done that way when fn returns (same task, same frame, same
    // animation start: only the number of flushes changes).
    const RB = { q: null };
    const restart = (...pairs) => {
        for (let i = 0; i < pairs.length; i += 2) pairs[i].classList.remove(pairs[i + 1]);
        if (RB.q) {
            RB.q.push(...pairs);
            return;
        }
        for (let i = 0; i < pairs.length; i += 2) void getComputedStyle(pairs[i]).animationName;
        for (let i = 0; i < pairs.length; i += 2) pairs[i].classList.add(pairs[i + 1]);
    };
    function restartTogether(fn) {
        if (RB.q) {
            fn();
            return;
        }
        RB.q = [];
        try {
            fn();
        } finally {
            const q = RB.q;
            RB.q = null;
            for (let i = 0; i < q.length; i += 2) void getComputedStyle(q[i]).animationName;
            for (let i = 0; i < q.length; i += 2) q[i].classList.add(q[i + 1]);
        }
    }
    const announce = (s) => {
        $("#announce").textContent = s;
    };
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const COARSE = mm("(pointer: coarse)");
    // THE FRAME. The layout follows the shape of the viewport and nothing else: wide and landscape is the desk (the map beside
    // the page); portrait or narrow stacks the map window over the page; short and wide (a phone on its side) sets them side by
    // side. What a pointer does is decided per event, by that event's pointer type, never by the width.
    const FRAME = {
        mode: "desk",
        tall: false,
        W: 0,
        H: 0,
        vw: 0,
        vh: 0,
        forced: false,
        soft: false,
        duck: false,
        term: false,
        user: { map: null, read: null },
        sig: "",
        t: 0,
    };
    const KB = { on: false, w: 0, full: 0, h: 0, st: 0, view: null };
    const DUCK = { user: -1e9, prog: -1e9, t: -1e9 }; // when a hand last moved the page, when the page last moved itself, when the map last ducked
    // the pointer that spoke last. Until one has, the primary pointer is the guess.
    const LAST = { touch: COARSE.matches && !FINE.matches };
    const frameMode = () => {
        const vw = root.clientWidth || window.innerWidth,
            vh = KB.on && KB.full ? KB.full : window.innerHeight;
        return vw >= 1024 && vw > vh * 0.9 ? "desk" : vw > vh && vw >= 560 ? "side" : "stack";
    }; // a big window that is all but square (1300x1400) is still a desk; 1024x1366 is a page and stacks
    FRAME.mode = frameMode();
    const narrow = () => FRAME.mode !== "desk"; // the split frames: the stack and the side by side
    const mapShown = () => FRAME.mode === "desk" || app.dataset.map === "full";
    if (Q.get("safe")) {
        const s = Q.get("safe")
            .split(",")
            .map((v) => Math.max(0, +v || 0));
        ["--sat", "--sar", "--sab", "--sal"].forEach((k, i) => root.style.setProperty(k, (s[i] || 0) + "px"));
    } // ?safe=t,r,b,l imitates a notch for a capture. Not a user feature.
    root.classList.toggle("touch", LAST.touch);
    // --ui, the interface scale: the label size of the largest world unit this window may use, over 14. Width sets it the way it
    // always did (14px up to 1440 wide, 17px at 1920, 21px at 2560) and height caps it, so a wide, short screen does not get
    // billboard labels. The title bar, readout, status block, pane, console and footer all follow it.
    const uiPx = () =>
        narrow()
            ? 14
            : Math.max(14, Math.min(28, Math.floor(14 + (root.clientWidth - 1440) / 160), Math.floor((14 * window.innerHeight) / 790)));
    const frameMax = () => Math.max(2000, 2.4 * window.innerHeight); // the same as --frame-max-width
    let UI = 1;
    function setUi() {
        UI = uiPx() / 14;
        root.style.setProperty("--ui", String(+UI.toFixed(4)));
        app.classList.toggle("framed", root.clientWidth > frameMax() + 1);
    }
    // ?slow=N stretches every animation N times so a capture tool can photograph the in-between frames. Not a user feature.
    const SLOW = Math.max(1, +Q.get("slow") || 1);
    const clock = () => performance.now() / SLOW;
    const later = (fn, ms) => setTimeout(fn, (ms || 0) * SLOW);
    if (SLOW > 1)
        ["animationstart", "transitionrun"].forEach((ev) =>
            document.addEventListener(
                ev,
                (e) => {
                    if (e.target.getAnimations)
                        e.target.getAnimations({ subtree: true }).forEach((a) => {
                            if (!a._slow) {
                                a._slow = 1;
                                a.playbackRate = a.playbackRate / SLOW;
                            }
                        });
                },
                true,
            ),
        );

    /* ---------------- one rAF loop; it sleeps when it has no jobs or the tab is hidden ---------------- */
    const loop = { on: false, jobs: new Set(), last: 0, errs: [] };
    function frame(now) {
        now /= SLOW;
        const dt = Math.min(50, Math.max(0.2, now - loop.last));
        loop.last = now;
        // a job that throws is dropped, remembered and reported; it can never take the loop (or the other jobs) down with it
        for (const j of Array.from(loop.jobs)) {
            let keep = false;
            try {
                keep = j(now, dt);
            } catch (e) {
                keep = false;
                if (loop.errs.length < 20) loop.errs.push(String((e && e.stack) || e));
                if (window.console) console.error("kc: job dropped", e);
            }
            if (keep === false) loop.jobs.delete(j);
        }
        if (loop.jobs.size && !document.hidden) requestAnimationFrame(frame);
        else loop.on = false;
    }
    function wake() {
        if (!loop.on && !document.hidden && loop.jobs.size) {
            loop.on = true;
            loop.last = clock();
            requestAnimationFrame(frame);
        }
    }
    function addJob(fn) {
        loop.jobs.add(fn);
        wake();
    }
    document.addEventListener("visibilitychange", wake);
    // perf: nothing loops while the tab is hidden. Every running infinite animation (the CSS loops and the packets) is paused
    // when the tab goes out of sight and played again from where it was when it comes back. One-shot animations are left
    // alone, so everything that is timed still ends when it always did.
    const napping = [];
    document.addEventListener("visibilitychange", () => {
        if (!document.getAnimations) return;
        if (!document.hidden) {
            for (const a of napping.splice(0)) {
                try {
                    if (a.playState === "paused") a.play();
                } catch (e) {
                    /* gone */
                }
            }
            return;
        }
        for (const a of document.getAnimations()) {
            const tm = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null;
            if (tm && tm.iterations === Infinity && a.playState === "running") {
                try {
                    a.pause();
                    napping.push(a);
                } catch (e) {
                    /* gone */
                }
            }
        }
    });
    // perf: the monitor's loops and the scale it is shown at. After any change that can move or scale the monitor on screen
    // (the camera, the title, a mode, a resize), once a frame has been drawn (so nothing is laid out early for it):
    //  - .monitor.whole is set while the monitor is on the device pixel grid at a whole scale, and taken off otherwise. It
    //    picks the compositor-only scanline crawl (see .mscan in the CSS); the loop that takes over is given the start time
    //    of the one it replaces, so the lines do not jump.
    //  - the grain moves by transform at every scale, and Chrome keeps the raster of a layer whose transform is animating
    //    when its scale changes: it would go on resampling the old one. So when the scale has changed the grain's loop is
    //    held for two frames, which makes Chrome draw the layer afresh at the new scale, and is then put back on the clock
    //    it had. redraw(el) adds a layer to the ones kept fresh this way: tear() gives it the slices it has torn.
    const redraw = (function () {
        if (!monitor || !window.MutationObserver || !monitor.getAnimations) return () => {};
        const scan = monitor.querySelector(".mscan"),
            layers = new Set([monitor.querySelector(".grain")].filter(Boolean));
        const loopOf = (el) =>
            el
                .getAnimations()
                .find((a) => a.effect && a.effect.getComputedTiming && a.effect.getComputedTiming().iterations === Infinity) || null;
        const near = (v, e) => Math.abs(v - Math.round(v)) < e; // a place within a layout unit (1/64px) of the grid is painted on it
        let drawn = 0,
            queued = false,
            held = null;
        function check() {
            queued = false;
            if (held || document.hidden || CAM.glide) return; // on the way the scale is new on every frame: camJob asks again when the camera has landed
            const w = monitor.offsetWidth,
                r = monitor.getBoundingClientRect(),
                d = window.devicePixelRatio || 1,
                k = w ? Math.round((r.width / w) * 1000) : 0;
            if (!k) return;
            const whole = near((k / 1000) * d, 0.002) && near(r.left * d, 0.05) && near(r.top * d, 0.05);
            if (scan && monitor.classList.contains("whole") !== whole) {
                const was = loopOf(scan),
                    t = was ? was.startTime : null,
                    c = was ? was.currentTime : null;
                monitor.classList.toggle("whole", whole);
                const now = loopOf(scan);
                // perf: the new loop first takes the old one's rate and its ?slow mark (under ?slow=N the old loop has already
                // been slowed, and the new one must run at that rate before it is given the start time, and not be slowed
                // twice), then its clock: the start time, or the time it had reached if it has no start time just now.
                if (now && was && now !== was) {
                    if (was._slow) now._slow = 1;
                    if (now.playbackRate !== was.playbackRate) now.playbackRate = was.playbackRate;
                    if (t !== null) now.startTime = t;
                    else if (c !== null) now.currentTime = c;
                }
            }
            if (k === drawn) return;
            drawn = k;
            held = [];
            for (const el of layers) {
                const a = loopOf(el);
                if (a && a.playState === "running" && a.startTime !== null) {
                    held.push([a, a.startTime]);
                    a.pause();
                }
            } // a loop that has not begun yet has no raster to be stale
            requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                    for (const [a, t] of held) {
                        try {
                            if (a.playState === "paused") a.startTime = t;
                        } catch (e) {
                            /* gone */
                        }
                    }
                    held = null;
                    later();
                }),
            );
        }
        function later() {
            if (!queued) {
                queued = true;
                requestAnimationFrame(() => setTimeout(check, 0));
            }
        }
        const mo = new MutationObserver(later);
        mo.observe(world, { attributes: true, attributeFilter: ["style", "class"] });
        mo.observe(app, { attributes: true, attributeFilter: ["class", "data-mode"] });
        mo.observe(stage, { attributes: true, attributeFilter: ["style", "class"] });
        // perf: on a reading view the gauge cancels a transition on every scroll step (about 13 a second), and each one used
        // to ask for a look. There, only a transition or animation on the monitor or on something it sits in is looked at
        // straight away (nothing else can move or scale it); the rest ask for one late look at most every 400ms, so nothing
        // is missed and a scroll does not pay for it. On the map every ending is looked at straight away, as before.
        let lazy = 0;
        const ended = (e) => {
            const t = e.target;
            if (app.dataset.mode !== "read" || !t || !t.contains || t.contains(monitor)) later();
            else if (!lazy)
                lazy = setTimeout(() => {
                    lazy = 0;
                    later();
                }, 400);
        };
        ["transitionend", "transitioncancel", "animationend"].forEach((t) => document.addEventListener(t, ended));
        document.addEventListener("visibilitychange", later);
        window.addEventListener("resize", later);
        later();
        return Object.assign(
            (el) => {
                if (!layers.has(el)) {
                    layers.add(el);
                    drawn = 0;
                    later();
                }
            },
            { settle: later },
        );
    })();

    /* ---------------- sound: a placeholder synth behind one cue table, off until asked ---------------- */
    const SFX = (function () {
        let ctx = null,
            out = null,
            on = false,
            noiseBuf = null;
        function ensure() {
            if (ctx) return true;
            try {
                const AC = window.AudioContext || window.webkitAudioContext;
                if (!AC) return false;
                ctx = new AC();
                out = ctx.createGain();
                out.gain.value = 0.55;
                const lp = ctx.createBiquadFilter();
                lp.type = "lowpass";
                lp.frequency.value = 5200;
                out.connect(lp);
                lp.connect(ctx.destination);
                noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.3), ctx.sampleRate);
                const d = noiseBuf.getChannelData(0);
                for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
                return true;
            } catch (e) {
                ctx = null;
                return false;
            }
        }
        function tone(f, at, dur, type, vol, f2) {
            const t = ctx.currentTime + at,
                o = ctx.createOscillator(),
                g = ctx.createGain();
            o.type = type || "square";
            o.frequency.setValueAtTime(f, t);
            if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
            g.gain.setValueAtTime(vol || 0.05, t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            o.connect(g);
            g.connect(out);
            o.start(t);
            o.stop(t + dur + 0.02);
        }
        function hiss(at, dur, vol, freq) {
            const t = ctx.currentTime + at,
                s = ctx.createBufferSource(),
                g = ctx.createGain(),
                bp = ctx.createBiquadFilter();
            s.buffer = noiseBuf;
            bp.type = "bandpass";
            bp.frequency.setValueAtTime(freq, t);
            bp.frequency.exponentialRampToValueAtTime(freq * 0.3, t + dur);
            g.gain.setValueAtTime(vol, t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            s.connect(bp);
            bp.connect(g);
            g.connect(out);
            s.start(t);
            s.stop(t + dur + 0.02);
        }
        const PENT = [440, 523.25, 587.33, 659.25, 783.99, 880];
        // THE CUE TABLE. Every sound the interface makes: its name, the moment it fires, and a stand-in voice from the synth above
        // (A minor pentatonic). Nothing else in the page knows how a cue sounds; it only ever calls SFX.play(name).
        // To swap in a real sample, hand its decoded AudioBuffer to SFX.sample(name, buffer): the cue then plays that instead.
        const CUES = {
            tick: {
                when: "the pointer locks onto a target; tab completes a command; an arrow key finds no road; the title prompt appears",
                syn() {
                    tone(2637, 0, 0.018, "square", 0.022);
                },
            },
            move: {
                when: "keyboard focus locks onto a target (the title's start row included); [ ] jumps a waypoint; the name decodes on the title",
                syn() {
                    tone(880, 0, 0.035, "square", 0.04);
                },
            },
            press: {
                when: "a button or a key goes down on a target",
                syn() {
                    tone(220, 0, 0.03, "square", 0.05);
                },
            },
            key: {
                when: "a character is typed in the console; a prompt line types itself on the title",
                syn() {
                    tone(1760, 0, 0.012, "square", 0.018);
                },
            },
            step: {
                when: "the marker passes a node on a walk (the pitch climbs per hop) or ends a walk that did not change the page; each exit answering contact",
                syn(i) {
                    tone(PENT[(i || 0) % PENT.length], 0, 0.05, "triangle", 0.09);
                },
            },
            confirm: {
                when: "a click or enter lands on a target; a command is entered; sound is switched on; the title is dismissed",
                syn() {
                    tone(659.25, 0, 0.05, "square", 0.045);
                    tone(880, 0.05, 0.09, "square", 0.045);
                },
            },
            arrive: {
                when: "the marker arrives and the page has changed",
                syn() {
                    tone(440, 0, 0.06, "triangle", 0.09);
                    tone(659.25, 0.06, 0.14, "triangle", 0.09);
                },
            },
            deny: {
                when: "a locked slab is knocked on; a command is refused",
                syn() {
                    tone(146.83, 0, 0.08, "sawtooth", 0.07);
                    tone(110, 0.09, 0.16, "sawtooth", 0.07);
                },
            },
            tx: {
                when: "the pane switches page; the terminal drawer opens",
                syn() {
                    hiss(0, 0.18, 0.07, 3200);
                    tone(110, 0, 0.14, "triangle", 0.1, 55);
                },
            },
            scan: {
                when: "every tenth of a hold-to-scan (the pitch rises with progress)",
                syn(p) {
                    tone(440 + 440 * (p || 0), 0, 0.025, "square", 0.02);
                },
            },
            scanok: {
                when: "a scan completes",
                syn() {
                    tone(587.33, 0, 0.05, "square", 0.04);
                    tone(783.99, 0.05, 0.05, "square", 0.04);
                    tone(880, 0.1, 0.12, "square", 0.04);
                },
            },
            boot: {
                when: "the title pulls back to the map",
                syn() {
                    tone(55, 0, 0.5, "triangle", 0.12, 220);
                    hiss(0, 0.25, 0.04, 1800);
                    [329.63, 440, 659.25].forEach((f, i) => tone(f, 0.18 + i * 0.09, 0.16, "square", 0.04));
                },
            },
            secret: {
                when: "the last slab is scanned and every road runs home",
                syn() {
                    [440, 523.25, 587.33, 659.25, 783.99, 880, 1318.5].forEach((f, i) => tone(f, i * 0.085, 0.16, "square", 0.045));
                },
            },
        };
        return {
            get on() {
                return on;
            },
            cues() {
                return Object.keys(CUES).map((name) => ({ name, when: CUES[name].when, sample: !!CUES[name].buf }));
            },
            sample(name, buffer) {
                if (CUES[name]) CUES[name].buf = buffer || null;
            },
            set(v) {
                on = !!v && ensure();
                if (on) this.play("confirm");
                return on;
            },
            play(name, arg) {
                const c = CUES[name];
                if (!on || !ctx || !c) return;
                try {
                    if (ctx.state === "suspended") ctx.resume();
                    if (c.buf) {
                        const s = ctx.createBufferSource();
                        s.buffer = c.buf;
                        s.connect(out);
                        s.start();
                    } else c.syn(arg);
                } catch (e) {
                    /* audio is optional */
                }
            },
        };
    })();
    function setSound(v) {
        const on = SFX.set(v);
        $("#sndbtn").setAttribute("aria-pressed", String(on));
        $("#sndv").textContent = on ? "on" : "off";
        $("#sndbtn").setAttribute("aria-label", "sound " + $("#sndv").textContent);
        return on;
    }
    // the title-bar switches are commands too: a click types and enters the same line the console would take
    function toggleSound() {
        const want = !SFX.on,
            on = setSound(want);
        echo("sound " + (want ? "on" : "off"), ["sound: " + (on ? "on" : "off")], VIEWS[state.view].path);
    }
    $("#sndbtn").addEventListener("click", toggleSound);

    /* ---------------- data: the filesystem is the map ---------------- */
    // a URL that is not a page: the address is the file that is not there. It is a view like the others, on the home map, but it is
    // not one of the places to see and nothing links to it.
    let MISSING = missingPath(currentURL());
    const VIEWS = own({
        ...SITE_VIEWS,
        missing: {
            url: currentURL(),
            path: MISSING.short,
            node: "hub",
            mode: "map",
            section: "home",
            cd: MISSING.short,
            title: "Bolin Zhu",
        },
    });
    const PLACES = Object.keys(SITE_VIEWS),
        NODES = own(SITE_NODES),
        FILES = own(TERMINAL_FILES),
        DIRS = own(TERMINAL_DIRS),
        CD = own(CD_TARGETS);
    // the address can also be changed by hand after the page has loaded, so the missing file is named again each time
    const nameMissing = () => {
        MISSING = missingPath(currentURL());
        Object.assign(VIEWS.missing, { url: currentURL(), path: MISSING.short, cd: MISSING.short });
        $("#missing-cmd").textContent = "$ cat " + MISSING.full;
        $("#missing-err").textContent = `cat: ${MISSING.full}: no such file or directory`;
        return "missing";
    };
    nameMissing();
    const IDS = Object.keys(NODES).filter((id) => id !== "hub");
    const KIDS = {};
    Object.keys(NODES).forEach((id) => {
        KIDS[id] = [];
    });
    IDS.forEach((id) => KIDS[NODES[id].parent].push(id));
    const FOGIDS = IDS.filter((id) => NODES[id].kind === "fog"),
        LOCKIDS = IDS.filter((id) => NODES[id].kind === "lock");
    const closedKind = (id) => !!NODES[id] && (NODES[id].kind === "fog" || NODES[id].kind === "lock"); // a place the marker never steps onto
    const depth = (id) => {
        let d = 0;
        while (NODES[id].parent) {
            d++;
            id = NODES[id].parent;
        }
        return d;
    };
    const chain = (id) => {
        const a = [];
        while (id) {
            a.push(id);
            id = NODES[id].parent;
        }
        return a;
    };
    function route(a, b) {
        const ca = chain(a),
            cb = chain(b);
        const lca = ca.find((x) => cb.includes(x));
        return { up: ca.slice(0, ca.indexOf(lca)), down: cb.slice(0, cb.indexOf(lca)).reverse() };
    }
    const hopsTo = (a, b) => {
        const r = route(a, b);
        return r.up.length + r.down.length;
    };

    // view = the page in the pane; at = the node the marker stands on. They part ways while you walk the roads.
    const state = {
        view: "home",
        at: "hub",
        want: null,
        sel: null,
        cur: null,
        tw: null,
        first: true,
        fromTerm: false,
        secret: store.get("bz-secret") === "1",
        denyFlag: false,
    };
    let seen;
    try {
        seen = new Set(JSON.parse(store.get("bz-seen") || "[]"));
    } catch (e) {
        seen = new Set();
    }
    const scanned = new Set((store.get("bz-scan") || "").split(",").filter((id) => FOGIDS.includes(id)));

    /* ---------------- text metrics the layout can use without touching the DOM ---------------- */
    const CH = 8.43,
        CH12 = 7.23,
        FOGW = 208,
        FOGH = 40,
        T = 4;
    // A node's geometry in design units, per projection: icon box, its half, how far the label sits from the centre (beside / above),
    // where a note hangs, the marker's side. The map is laid out in these units and multiplied by the world unit u; the rail runs at u = 1.
    const GEO = {
        map: { ico: 25, ih: 13, lx: 18, lt: 44, nx: 24, ny: 16, mk: 20 },
        tree: { ico: 17, ih: 9, lx: 14, lt: 40, nx: 20, ny: 14, mk: 12 },
    };
    const lblW = (id) => {
        const n = NODES[id];
        return R(n.label.length * CH + 12 + (n.chip ? n.chip.length * CH12 + 20 : 0) + (n.kind === "exit" ? 16 : 0));
    };
    const noteW = (id) => {
        const n = NODES[id];
        return n.kind === "fog" ? FOGW : n.note ? R(n.note.length * CH12) : 0;
    };
    const noteH = (id) => (NODES[id].kind === "fog" ? FOGH : 24);
    stage.style.setProperty("--fogw", FOGW + "px");
    stage.style.setProperty("--fogh", FOGH + "px");
    // one small pixel icon per kind of place: directory, file, server, mailbox, locked box, way out
    const ICONS = {
        dir: '<path class="b" d="M1.5 3.5H6.5L8.5 5.5H15.5V14.5H1.5Z"/><path class="i" d="M1.5 7.5H15.5"/>',
        leaf: '<path class="b" d="M3.5 1.5H10.5L13.5 4.5V15.5H3.5Z"/><path class="i" d="M10.5 1.5V4.5H13.5M6 8.5H11M6 11.5H11"/>',
        srv: '<path class="b" d="M1.5 2.5H15.5V7.5H1.5ZM1.5 9.5H15.5V14.5H1.5Z"/><path class="p" d="M4 4H6V6H4ZM4 11H6V13H4ZM9 4.5H13V5.5H9ZM9 11.5H13V12.5H9Z"/>',
        mail: '<path class="b" d="M1.5 3.5H15.5V13.5H1.5Z"/><path class="i" d="M1.5 3.5L8.5 9.5L15.5 3.5"/>',
        fog: '<path class="b" d="M2.5 2.5H14.5V14.5H2.5Z"/><path class="p" d="M7 6H10V9H9V12H8V9H7Z"/><path class="o" d="M5.5 6.5H11.5M5.5 8.5H11.5M5.5 10.5H9.5"/>',
        lock: '<path class="b" d="M2.5 2.5H14.5V14.5H2.5Z"/><path class="p" d="M7 6H10V9H9V12H8V9H7Z"/>',
        exit: '<path class="b" d="M2.5 2.5H14.5V14.5H2.5Z"/><path class="p" d="M6 6H11V11H6Z"/>',
    };

    /* ---------------- build nodes + roads ---------------- */
    const SVGNS = "http://www.w3.org/2000/svg";
    const els = {},
        roads = {};
    IDS.forEach((id) => {
        const n = NODES[id];
        const road = document.createElementNS(SVGNS, "path");
        road.setAttribute("class", "road");
        road.dataset.depth = depth(id);
        svg.append(road);
        roads[id] = road;
        let el;
        if (n.href) {
            el = document.createElement("a");
            el.href = n.href;
            if (!n.href.startsWith("mailto")) {
                el.target = "_blank";
                el.rel = "noreferrer";
            }
        } else if (closedKind(id) || n.cmd) {
            el = document.createElement("button");
            el.type = "button";
        } else {
            el = document.createElement("a");
            el.href = VIEWS[n.view].url;
        }
        el.className = "node";
        el.dataset.id = id;
        el.dataset.kind = n.kind;
        el.dataset.depth = depth(id);
        el.tabIndex = -1;
        if (n.type) el.dataset.type = n.type;
        if (closedKind(id)) el.setAttribute("aria-label", `${n.label} ${n.chip} ${n.note}`);
        if (n.kind === "lock") {
            el.dataset.cur = "deny";
            road.classList.add("shut");
        }
        el.style.setProperty("--lw", lblW(id) + "px");
        const chip = n.chip ? `<span class="chip ${n.chip === "LIVE" ? "inv" : "out"}">${n.chip}</span>` : "";
        const ext = n.kind === "exit" ? `<span class="ext" aria-hidden="true">↗</span>` : "";
        const note = !n.note
            ? ""
            : n.kind === "fog"
              ? `<span class="note"><span class="n1">${n.note}</span>${n.quote ? `<span class="n2 redact bar" data-q="${id}"></span>` : `<span class="n2 none">--</span>`}</span>`
              : `<span class="note">${n.note}</span>`;
        el.innerHTML =
            `<svg class="dot" viewBox="0 0 17 17" aria-hidden="true">${ICONS[n.icon || n.kind] || ICONS.leaf}</svg><span class="ring" aria-hidden="true"></span><span class="lbl"><span class="nm">${n.short ? `<span class="lg">${n.label}</span><span class="sh">${n.short}</span>` : n.label}</span>${chip}${ext}</span>` +
            note;
        el.style.setProperty("--dp", depth(id));
        road.style.setProperty("--dp", depth(id));
        nodesEl.append(el);
        els[id] = el;
    });
    els.hub = $("#hubname");
    const NAME_HTML = els.hub.innerHTML;

    /* ---------------- layout: a pure function of the tree and the stage size ---------------- */
    // Map projection: the hub's branches are dealt to compass sides by size (largest east, then south, north, west) and each
    // side has one rule for placing a directory and fanning its children. That figure is built in design units for a spread s,
    // then multiplied by the world unit u (label px / 14) and nudged until it sits on the stage clear of the HUD plates.
    // The biggest u the window allows wins; if not even the smallest fits, the stage pans.
    function sidesOf() {
        const br = KIDS.hub.map((id, i) => ({ id, w: Math.max(1, KIDS[id].length), i })).sort((p, q) => q.w - p.w || p.i - q.i);
        const order = ["E", "S", "N", "W"],
            S = { E: [], S: [], N: [], W: [] };
        br.forEach((b, k) => S[k < 4 ? order[k] : k % 2 ? "W" : "E"].push(b.id));
        return S;
    }
    function rectOf(id, p, g, u) {
        g = g || GEO.tree;
        u = u || 1;
        const w = lblW(id) * u,
            ih = g.ih * u,
            hl = Math.max(ih, 11 * u),
            lx = g.lx * u;
        let r;
        if (p.side === "r") r = [p.x - ih, p.y - hl, p.x + lx + w, p.y + hl];
        else if (p.side === "l") r = [p.x - lx - w, p.y - hl, p.x + ih, p.y + hl];
        else if (p.side === "t") r = [Math.min(p.x - ih, p.x - w / 2), p.y - g.lt * u, Math.max(p.x + ih, p.x + w / 2), p.y + ih];
        else r = [Math.min(p.x - ih, p.x - w / 2), p.y - ih, Math.max(p.x + ih, p.x + w / 2), p.y + lx + 22 * u];
        if (p.note) r = [Math.min(r[0], p.note.x), r[1], Math.max(r[2], p.note.x + p.note.w), Math.max(r[3], p.note.y + p.note.h)];
        return r;
    }
    // cm: the compact figure, for stages too short for the ordinary one. Same rules, shorter gaps: the north branch sits closer
    // to the portrait, and the rows of the east column and of contact are set closer.
    // vs: the vertical stretch, for a stage taller than it is wide (a desk window that is all but square). Nothing is drawn
    // larger: the room goes into the roads that run up and down, to about, to contact and between the rows of the east column.
    function mapBuild(s, cm, vs) {
        vs = vs || 1;
        const hw = R(248 * s),
            hh = R(156 * s),
            sm = s < 0.9,
            capH = sm ? 100 : 150,
            G = GEO.map;
        // a row is as tall as what hangs under its label: a fog slab, a one-line note, or nothing
        const rowH = (c) =>
            R((NODES[c].kind === "fog" ? FOGH + (cm ? 36 : 40) : NODES[c].note ? (cm ? 56 : 60) : cm ? 32 : 34) * (1 + (vs - 1) * 0.6));
        const fw = Math.round(Math.max(160, Math.min(248, FOGW * s)) / T) * T,
            arm = 104 * s;
        const nW = (id) => (NODES[id].kind === "fog" ? fw : noteW(id));
        const n = {},
            nav = { hub: {} },
            S = sidesOf();
        const put = (id, x, y, side, pts) => {
            n[id] = { x, y, side, show: 1, pts };
        };
        let eBottom = -1e9;
        [
            ["E", 1, "ArrowRight", "ArrowLeft"],
            ["W", -1, "ArrowLeft", "ArrowRight"],
        ].forEach(([sd, k, outK, inK]) => {
            const list = S[sd];
            if (!list.length) return;
            const bands = list.map((id) => {
                const kids = KIDS[id],
                    rich = kids.some((c) => NODES[c].note),
                    single = kids.length === 1 && !rich;
                return { id, kids, rich, single, h: single || !kids.length ? 34 : kids.reduce((a, c) => a + rowH(c), 0) };
            });
            const total = bands.reduce((a, b) => a + b.h, 0) + (bands.length - 1) * 30;
            let y = -total / 2;
            const port = [(k * hw) / 2, 0];
            nav.hub[outK] = list[0];
            bands.forEach((b, bi) => {
                const yc = bands.length === 1 ? 0 : y + b.h / 2;
                y += b.h + 30;
                const dx = k * (hw / 2 + Math.max(arm, lblW(b.id) / 2 + 20));
                put(
                    b.id,
                    dx,
                    yc,
                    "t",
                    bands.length === 1 ? [port, port, [dx, yc], [dx, yc]] : [port, [port[0] + k * 20, 0], [port[0] + k * 20, yc], [dx, yc]],
                );
                nav[b.id] = {
                    [inK]: "hub",
                    [outK]: b.kids[0],
                    ArrowUp: bands[bi - 1] && bands[bi - 1].id,
                    ArrowDown: bands[bi + 1] && bands[bi + 1].id,
                };
                if (b.single) {
                    const c = b.kids[0],
                        cx = dx + k * Math.max(arm, (lblW(b.id) + lblW(c)) / 2 + 18);
                    put(c, cx, yc, "t", [
                        [dx, yc],
                        [dx, yc],
                        [cx, yc],
                        [cx, yc],
                    ]);
                    nav[c] = { [inK]: b.id };
                } else {
                    let top = yc - b.h / 2;
                    b.kids.forEach((c, i) => {
                        const stub = Math.max(52 * s, lblW(b.id) / 2 + 12),
                            cx = dx + k * (stub + 40 * s),
                            cy = top + (NODES[c].note ? 18 : rowH(c) / 2);
                        top += rowH(c);
                        put(c, cx, cy, k > 0 ? "r" : "l", [
                            [dx, yc],
                            [dx + k * stub, yc],
                            [dx + k * stub, cy],
                            [cx, cy],
                        ]);
                        if (NODES[c].note) n[c].note = { x: k > 0 ? cx + G.nx : cx - G.nx - nW(c), y: cy + G.ny, w: nW(c), h: noteH(c) };
                        nav[c] = { [inK]: b.id, ArrowUp: b.kids[i - 1], ArrowDown: b.kids[i + 1] };
                        if (k > 0) eBottom = Math.max(eBottom, rectOf(c, n[c], G, 1)[3]);
                    });
                }
            });
        });
        S.N.slice(0, 1).forEach((id) => {
            const kids = KIDS[id],
                dy = -(hh / 2 + R(Math.max(60 * s, cm ? 44 : 52) * vs)),
                cy = dy - R(Math.max(62 * s, cm ? 50 : 58) * vs);
            put(id, 0, dy, "r", [
                [0, -hh / 2],
                [0, -hh / 2],
                [0, dy],
                [0, dy],
            ]);
            const colP = Math.max(40, ...kids.map(lblW)) + 32 * s;
            nav.hub.ArrowUp = id;
            nav[id] = {
                ArrowDown: "hub",
                ArrowUp: kids[Math.floor((kids.length - 1) / 2)],
                ArrowLeft: kids[0],
                ArrowRight: kids[kids.length - 1],
            };
            kids.forEach((c, i) => {
                const cx = (i - (kids.length - 1) / 2) * colP;
                put(c, cx, cy, "t", [
                    [0, dy],
                    [0, dy],
                    [0, cy],
                    [cx, cy],
                ]);
                nav[c] = { ArrowDown: id, ArrowLeft: kids[i - 1], ArrowRight: kids[i + 1] };
            });
        });
        S.S.slice(0, 1).forEach((id) => {
            const kids = KIDS[id],
                px = hw / 2,
                py = hh / 2,
                rowP = R((cm ? 28 : 32) * (1 + (vs - 1) * 0.35)),
                half = ((kids.length - 1) / 2) * rowP;
            const dy = Math.max(py + capH + 16 + R((vs - 1) * 90), eBottom + 24 + half + 13);
            put(id, px, dy, "b", [
                [px, py],
                [px, py],
                [px, dy],
                [px, dy],
            ]);
            nav.hub.ArrowDown = id;
            nav[id] = { ArrowUp: "hub", ArrowLeft: "hub", ArrowRight: kids[0], ArrowDown: kids[0] };
            kids.forEach((c, i) => {
                const stub = 52 * s,
                    cx = px + stub + 40 * s,
                    cy = dy + (i - (kids.length - 1) / 2) * rowP;
                put(c, cx, cy, "r", [
                    [px, dy],
                    [px + stub, dy],
                    [px + stub, cy],
                    [cx, cy],
                ]);
                nav[c] = { ArrowLeft: id, ArrowUp: kids[i - 1] || id, ArrowDown: kids[i + 1] };
            });
        });
        const rects = [[-hw / 2, -hh / 2 - 32, hw / 2, hh / 2 + capH]];
        IDS.forEach((id) => {
            if (n[id]) rects.push(rectOf(id, n[id], G, 1));
        });
        const bbox = rects.reduce(
            (a, r) => [Math.min(a[0], r[0]), Math.min(a[1], r[1]), Math.max(a[2], r[2]), Math.max(a[3], r[3])],
            [1e9, 1e9, -1e9, -1e9],
        );
        return { n, nav, hw, hh, sm, fw, rects, bbox, s };
    }
    const builds = {};
    const built = (s, cm, vs) => {
        const k = s.toFixed(2) + (cm ? "c" : "") + (vs && vs !== 1 ? "v" + vs.toFixed(2) : "");
        return builds[k] || (builds[k] = mapBuild(+s.toFixed(2), !!cm, vs || 1));
    };
    // the plates on the stage: the status block bottom left (as wide as its rows), the one-line readout along the top
    // (last, so a stage that drops the status block keeps only that one)
    const statusRows = () => (window.innerHeight <= 960 || window.innerWidth < 1600 ? 3 : 7);
    function hudRects(W, H) {
        const sh = (34 + statusRows() * 24) * UI;
        return [
            [24, H - 22 - sh, (statusRows() === 3 ? 258 : 350) * UI, H],
            [24, 8, 566 * UI, 12 + 26 * UI],
        ];
    }
    // label sizes to try, largest first, from the interface scale's own size (14px up to 1440 wide, 17px at 1920x1080,
    // 19px at 2560x1080, 25px at 3440x1440) down; never under 12px
    function worldUnits() {
        const forced = +Q.get("u");
        if (forced) return [Math.max(8, Math.min(28, R(forced * 14)))]; // ?u=N pins the unit so a capture tool can force the panning stage. Not a user feature.
        const top = uiPx(),
            list = [];
        for (let px = top; px >= 12; px--) list.push(px);
        return list;
    }
    function mapLayout(W, H) {
        const hud = hudRects(W, H),
            G = GEO.map;
        // bare: 0 keeps both plates, 1 drops the status block, 2 drops the readout strip as well (it also goes when the stage pans)
        const place = (b, u, ox, oy, pan, bare) => {
            const X = (v) => R(v * u + ox),
                Y = (v) => R(v * u + oy);
            const fw = Math.round((b.fw * u) / T) * T,
                fh = Math.round((FOGH * u) / T) * T,
                nx = R(G.nx * u),
                ny = R(G.ny * u);
            const out = {
                proj: "map",
                W,
                H,
                s: b.s,
                u,
                pan: !!pan,
                fogw: fw,
                fogh: fh,
                nav: b.nav,
                hub: { x: X(0), y: Y(0), w: R(b.hw * u), h: R(b.hh * u), variant: "full", sm: b.sm },
                n: {},
                treeY: 0,
                statusY: 0,
                h: H,
                hud: bare > 1 ? [] : bare ? hud.slice(-1) : hud,
                nostatus: bare > 0,
                noread: bare > 1,
            };
            out.rects = b.rects.map((r) => [r[0] * u + ox, r[1] * u + oy, r[2] * u + ox, r[3] * u + oy]);
            out.ext = [b.bbox[0] * u + ox, b.bbox[1] * u + oy, b.bbox[2] * u + ox, b.bbox[3] * u + oy]; // the figure's own box, before the camera
            IDS.forEach((id) => {
                const p = b.n[id];
                if (!p) {
                    const q = out.n[NODES[id].parent] || { x: X(0), y: Y(0) };
                    out.n[id] = {
                        x: q.x,
                        y: q.y,
                        side: "r",
                        show: 0,
                        pts: [
                            [q.x, q.y],
                            [q.x, q.y],
                            [q.x, q.y],
                            [q.x, q.y],
                        ],
                    };
                    return;
                }
                const o = (out.n[id] = { x: X(p.x), y: Y(p.y), side: p.side, show: 1, pts: p.pts.map((q) => [X(q[0]), Y(q[1])]) });
                if (p.note) {
                    const fog = NODES[id].kind === "fog",
                        w = fog ? fw : R(p.note.w * u),
                        h = fog ? fh : R(p.note.h * u);
                    o.note = { x: p.side === "l" ? o.x - nx - w : o.x + nx, y: o.y + ny, w, h };
                }
            });
            return out;
        };
        const fit = (b, u, slack, hud) => {
            const bb = b.bbox;
            if ((bb[2] - bb[0]) * u * slack > W - 32 || (bb[3] - bb[1]) * u * slack > H - 28) return null;
            const x0 = 16 - bb[0] * u,
                x1 = W - 16 - bb[2] * u,
                y0 = 14 - bb[1] * u,
                y1 = H - 14 - bb[3] * u,
                px = (x0 + x1) / 2,
                py = (y0 + y1) / 2;
            const clear = (ox, oy) =>
                b.rects.every((r) =>
                    hud.every(
                        (h) => r[2] * u + ox < h[0] - 8 || r[0] * u + ox > h[2] + 8 || r[3] * u + oy < h[1] - 8 || r[1] * u + oy > h[3] + 8,
                    ),
                );
            let best = null,
                bd = 1e9;
            for (let oy = Math.max(y0, py - 96); oy <= Math.min(y1, py + 96); oy += 6)
                for (let ox = Math.max(x0, px - 60); ox <= Math.min(x1, px + 60); ox += 6) {
                    const dd = Math.abs(ox - px) * 1.5 + Math.abs(oy - py);
                    if (dd < bd && clear(ox, oy)) {
                        best = [ox, oy];
                        bd = dd;
                    }
                }
            return best;
        };
        // per unit, largest first: leave about 9% of slack around the figure so the camera can push in and still show all of it;
        // else fit it edge to edge (the camera then stays where it is: nothing is ever pushed off the stage); else, at laptop
        // label sizes and below, give the map the corner the status block was standing in (its rows are one `status` away)
        const tries = [
            { slack: 1.09, min: 0.86, bare: 0 },
            { slack: 1, min: 0.78, bare: 0 },
            { slack: 1, min: 0.78, bare: 1 },
        ];
        // the slack is there for the camera, so that try only takes a spread the camera can really push in on, in every region,
        // with the plates where they are (a figure wedged between the readout and the status block has slack and still no push)
        const pushes = (o, k) => (calm() ? 3 : ["projects", "blog", "about"].filter((v) => camFor(o, v, k).k > 1).length);
        const attempt = (px, t) => {
            const u = px / 14;
            let two = null,
                small = null;
            for (let s = 1.6; s >= t.min - 1e-6; s -= 0.02) {
                const b = built(s, t.cm),
                    at = fit(b, u, t.slack, t.bare > 1 ? [] : t.bare ? hud.slice(-1) : hud);
                if (!at) continue;
                const out = place(b, u, R(at[0]), R(at[1]), false, t.bare);
                if (t.slack === 1) return out;
                const n = pushes(out, 1.05);
                if (n === 3) return out;
                if (n === 2 && !two) two = out; // two regions of three push: kept if no tighter spread pushes all three
                if (n < 2 && !small && pushes(out, 1.03) >= 2) small = out; // or only the smallest push fits
            }
            return two || small;
        };
        // a stage taller than it is wide (a desk window that is all but square) leaves the figure a band of empty stage above
        // and below: the same figure, at the same unit and spread, is stretched up and down until it holds about two thirds of
        // the height. Its width does not change, so whatever fitted side to side still does.
        const tall = (out, t) => {
            if (H <= W || out.pan) return out;
            const fh = out.ext[3] - out.ext[1];
            if (fh >= H * 0.62) return out;
            for (let vs = 2.6; vs > 1.05; vs -= 0.1) {
                const b = built(out.s, t.cm, +vs.toFixed(2));
                if ((b.bbox[3] - b.bbox[1]) * out.u > H * 0.7) continue;
                const hd = t.bare > 1 ? [] : t.bare ? hud.slice(-1) : hud,
                    at = fit(b, out.u, 1, hd);
                if (at) return place(b, out.u, R(at[0]), R(at[1]), false, t.bare);
            }
            return out;
        };
        for (const px of worldUnits())
            for (const t of tries) {
                if (t.bare && px > 14) continue;
                const out = attempt(px, t);
                if (out) return tall(out, t);
            }
        // a stage too short for that: first the compact figure under the readout strip; then the ordinary figure with the strip
        // moved up into the title bar; then the compact figure without it. The whole figure is shown in each.
        for (const t of [{ bare: 1, cm: true }, { bare: 2 }, { bare: 2, cm: true }])
            for (const px of worldUnits()) {
                if (px > 14) continue;
                const out = attempt(px, { slack: 1, min: 0.78, bare: t.bare, cm: t.cm });
                if (out) return out;
            }
        // not even that fits: smallest unit, tightest spread, compact, centred, no plates, and the stage pans by drag (the camera keeps the marker in view)
        const us = worldUnits(),
            u = us[us.length - 1] / 14,
            b = built(0.78, true);
        return place(b, u, R((W - (b.bbox[0] + b.bbox[2]) * u) / 2), R((H - (b.bbox[1] + b.bbox[3]) * u) / 2), true, 2);
    }
    // Tree projection: the same tree as indented rows (the reading rail, narrow windows, phones).
    function treeLayout(W, H, nar, open, read, sc) {
        const touch = !FINE.matches,
            short0 = H < 700;
        // one build of the rail: short = the smaller portrait, ls = the $ ls row, st = the status rows, rowH = the row pitch
        const build = (short, ls, st, rowH) => {
            const out = {
                proj: "tree",
                W,
                H,
                nav: { hub: {} },
                n: {},
                treeY: 0,
                statusY: 0,
                lsY: 0,
                motdY: 0,
                h: H,
                nostatus: false,
                nols: !ls,
            };
            const mx = nar ? 16 : 40,
                mw = nar ? Math.min(W - 32, 220) : W - 72,
                mh = nar ? 124 : short ? 112 : 150,
                top = nar ? 52 : short ? 50 : 62;
            out.hub = { x: mx + mw / 2, y: top + mh / 2, w: mw, h: mh, variant: "rail" };
            const aW = [mx, top + mh / 2],
                gx = nar ? 6 : 24,
                vis = nar ? open : true,
                cap = top + mh + 66;
            out.lsY = cap + (short ? 10 : 18);
            out.treeY = nar ? top + mh + 128 : ls ? out.lsY + (touch ? 62 : 52) + (short ? 12 : 20) : top + mh + (short && touch ? 84 : 96);
            let y = out.treeY + 46,
                prev = "hub";
            const order = [];
            (function walk(id, d) {
                KIDS[id].forEach((k) => {
                    if (NODES[k].kind === "exit") return;
                    order.push([k, d]);
                    walk(k, d + 1);
                });
            })("hub", 1);
            order.forEach(([id, d]) => {
                const x = gx + 24 + (d - 1) * 36,
                    par = NODES[id].parent;
                const p = par === "hub" ? null : out.n[par];
                out.n[id] = {
                    x,
                    y,
                    side: "r",
                    show: vis ? 1 : 0,
                    pts: p
                        ? [
                              [p.x, p.y],
                              [p.x, p.y],
                              [p.x, y],
                              [x, y],
                          ]
                        : [aW, [gx, aW[1]], [gx, y], [x, y]],
                };
                if (NODES[id].kind === "fog") {
                    const fx = x + lblW(id) + 20,
                        fw = Math.max(40, Math.min(104, W - fx - 14));
                    out.n[id].note = { x: fx, y: y - 8, w: fw, h: 16 };
                    out.fw = fw;
                }
                const kid = KIDS[id].find((k) => NODES[k].kind !== "exit");
                out.nav[id] = { ArrowUp: prev, ArrowLeft: par, ArrowRight: kid };
                out.nav[prev].ArrowDown = id;
                prev = id;
                y += rowH;
            });
            IDS.filter((id) => !out.n[id]).forEach((id) => {
                const q = out.n[NODES[id].parent];
                out.n[id] = {
                    x: q.x,
                    y: q.y,
                    side: "r",
                    show: 0,
                    pts: [
                        [q.x, q.y],
                        [q.x, q.y],
                        [q.x, q.y],
                        [q.x, q.y],
                    ],
                };
            });
            out.rows = y - rowH / 2; // the foot of the last row
            out.statusY = y + (short ? 2 : 8);
            if (nar) {
                out.h = open ? y + 8 + 120 : out.treeY - 14;
                return out;
            }
            // status rows (NLP, uptime, os) then the motd
            const sH = 108;
            out.nostatus = !st;
            out.motdY = out.nostatus ? Math.max(y + 4, H - 44) : Math.max(out.statusY + sH + 14, H - 44);
            out.need = out.motdY + 22 + 18; // what this build wants: the motd line with its margin under it
            out.h = Math.max(H, out.motdY + 22 + 6); // what it scrolls to if it does not get it
            return out;
        };
        if (nar) return build(false, false, true, 40); // a finger gets 40px rows at every width
        // The reading rail stays as quiet as it was: no $ ls row, and the status block is dropped when it does not fit.
        // A touch screen from 1024 wide gets the same rail for the whole site, with 40px rows. What does not fit goes in this
        // order: the status rows, the $ ls row (the tree's own folders and the portrait are the same four places), the tall
        // portrait, and last the row pitch, so that every row of the tree is on screen before anything has to scroll.
        const ls = !read,
            rowH = touch ? 40 : short0 ? 22 : 24;
        const tries = [[short0, ls, true, rowH]];
        if (sc) tries.push([true, ls, true, rowH]); // a scaled rail takes the smaller portrait before it lets the status rows go
        tries.push([short0, ls, false, rowH]);
        if (touch) tries.push([short0, false, false, rowH], [true, false, false, rowH]);
        let out = null;
        for (const t of tries) {
            out = build(t[0], t[1], t[2], t[3]);
            if (out.need <= H) return out;
        }
        if (touch && out.rows > H - 6) {
            const tight = build(true, false, false, 36);
            if (tight.rows <= H - 6) out = tight;
        }
        return out;
    }
    // The compact figure, for the split frames: the whole overworld always fits its window. Glyphs keep a readable size (12px is
    // the floor) and the spare room goes into the roads, so nothing is scaled down to fit: about north with its two files, blog
    // west, projects east with the server, the locked door and the two slabs in a column, contact south with the four exits in
    // a row. Every node gets a hit rectangle of at least 44 by 44. Whole pixels throughout; the world unit stays 1.
    const CHW = CH / 14,
        MOTD = "What did the average hide?",
        CAPTION = "Bolin Zhu · Chicago",
        EXITS = ["mail", "linkedin", "github", "resume"];
    // sq: the squeeze, for a window too short for the ordinary figure. 1: the two files sit closer to about and their labels
    // share the readout's line (it stands clear of them at the right). 2: the same without sharing the line. `fits` says
    // whether the portrait still got its 44px.
    function compactLayout(W, H, noMotd, sq) {
        const u = clamp(Math.min(W / 380, H / 320), 1, 1.6),
            wide = W >= 600,
            tight = W < 344;
        const f = R(clamp(12 * u, 12, 15)),
            ch = f * CHW,
            f2 = Math.max(12, f - 2),
            ch2 = f2 * CHW,
            lh = R(f * 1.5); // 12px is the floor for anything printed on the map
        const ico = 2 * Math.floor(clamp(17 * u, 17, 23) / 2) + 1,
            ih = ico / 2,
            lx = R(ih + 7),
            pad = tight ? 6 : R(8 * u),
            up = lh + 4;
        const nameOf = (id) => NODES[id].short || NODES[id].label,
            lw = (id) => nameOf(id).length * ch,
            chipW = (t) => t.length * ch2 + 12;
        // horizontal: what the west and the east need, the portrait gets the rest. Under 344px every gap gives up what it can spare.
        const x001w = pad + Math.max(22, lw("001") / 2 + 4);
        let bx = wide ? x001w + Math.max(R(54 * u), (lw("001") + lw("blog")) / 2 + 18) : pad + Math.max(22, lw("blog") / 2 + 2);
        const gW = tight ? lw("blog") / 2 + 7 : Math.max(R(28 * u), lw("blog") / 2 + 10);
        const pGap = tight ? lw("projects") / 2 + 6 : Math.max(R(32 * u), lw("projects") / 2 + 8),
            stub = tight ? pGap - 3 : pGap,
            kid = tight ? 12 : Math.max(18, R(18 * u)); // tight: the two labels beside the portrait stand clear of its frame, and the portrait pays for it (hwMin)
        const sentimentRow = Math.max(lw("sentiment"),lw("a")) + (tight ? 4 : 8) + chipW("LIVE"),
            fogLbl = lw("a") + (tight ? 5 : 8) + (wide ? chipW("LOG") + 6 : 0);
        const slabMin = Math.ceil(Math.max(64, sentimentRow - fogLbl, NODES.a.note.length * ch2 + 14) / 4) * 4,
            slabMax = R((200 * Math.min(u, 1.25)) / 4) * 4; // the face always has room for its one word
        const fixed = bx + gW + pGap + stub + kid + lx + fogLbl + pad;
        const hwRoom = W - fixed - slabMin,
            slabPref = wide ? Math.max(slabMin, 128) : slabMin; // a wide window gives the slabs a real face before the portrait grows
        const hwMin = tight ? 52 : 60;
        let hw = clamp(Math.max(W - fixed - slabPref, Math.min(170, hwRoom)), hwMin, R(248 * Math.min(u, 1.2)));
        // the exits: a row when each label has air in its quarter of the window, without the arrow when that is what buys the air,
        // and under their icons when not even that does
        const cell = (W - 2 * pad) / 4,
            exW =
                Math.max.apply(
                    null,
                    EXITS.map((id) => nameOf(id).length),
                ) * ch2;
        const exits = lx + exW + 6 + ch2 + ih + 8 <= cell ? "row" : lx + exW + ih + 8 <= cell ? "bare" : "stack";
        const eb = exits === "stack" ? ih + lh + 8 : 22; // what the exits need under their centre line
        // vertical: the two files, about, the portrait and its lines, contact, the exits
        let nameF = R(clamp(15 * u, 15, 22));
        const nameH = R(nameF * 1.3) + 4,
            motdH = f2 + 8;
        let y1 = pad + up + ih + (sq === 1 ? 0 : 18),
            g1 = sq ? 36 : Math.max(46, R(44 * u)),
            g2 = Math.max(24, R(26 * u)),
            gC = 26,
            gE = exits === "stack" ? 38 : Math.max(46, R(46 * u)); // 18px: the readout's own line across the top
        const room = H - pad - eb - y1 - g1 - g2 - gC - gE - nameH;
        if (!sq && room < 44) return compactLayout(W, H, true, 1);
        const tag = wide && room - motdH - (f2 + 8) >= 150,
            tagH = tag ? f2 + 8 : 0;
        const nomotd = !!noMotd || room - motdH < 56,
            under = nameH + tagH + (nomotd ? 0 : motdH);
        const hhMax = room + nameH - under;
        let hh = Math.max(44, R(hw * 0.63)); // the portrait is a target too: never under 44px high
        if (hh > hhMax) {
            hh = Math.max(44, Math.floor(hhMax));
            hw = Math.max(hwMin, R(hh / 0.63));
        }
        // the motd runs out to the right of the portrait: if it would reach the slabs' road it is left out, and the layout is done again without it
        if (!nomotd && 14 + MOTD.length * ch2 > hw + pGap + stub - 4) return compactLayout(W, H, true, sq);
        nameF = Math.max(12, Math.min(nameF, Math.floor((hw - 16) / (11 * CHW))));
        const cap = hw >= CAPTION.length * ch2 + 12 ? "full" : hw >= 7 * ch2 + 12 ? "short" : "none";
        const sv = Math.max(0, hhMax - hh);
        y1 += sv * 0.16;
        g1 += sv * 0.12;
        g2 += sv * 0.1;
        gC += sv * 0.2;
        gE += sv * 0.14;
        // spare width: half of it widens the slabs, the rest opens the roads
        let extra = Math.max(0, W - fixed - slabMin - hw);
        const slabW = Math.min(slabMax, Math.floor((slabMin + extra * 0.5) / 4) * 4);
        extra -= slabW - slabMin;
        const shift = extra * 0.2;
        bx += shift;
        const hubL = R(bx + gW + extra * 0.2),
            hubR = hubL + hw,
            hx = R(hubL + hw / 2);
        if (sq === 1 && hx + Math.max(R(38 * u), (lw("whoami") + lw("history")) / 4 + 12) + lw("history") / 2 + 8 > W - 17 * ch2 - 24)
            return compactLayout(W, H, true, 2); // the history label would run into the readout: it keeps its own line
        const px = R(hubR + pGap + extra * 0.25),
            busX = px + stub,
            kx = busX + kid;
        const y2 = R(y1 + g1),
            hubTop = R(y2 + g2),
            hubBot = hubTop + hh,
            cy = R(hubTop + hh / 2),
            yC = R(hubBot + under + gC),
            yE = R(yC + gE);
        y1 = R(y1);
        const n = {},
            box = {},
            vis = {};
        // box: what a finger can hit (44px at least). vis: what is painted (icon, label, slab), which is what the zone frame goes round.
        const put = (id, x, y, side, hit, pts, rw, rh) => {
            x = R(x);
            y = R(y);
            pts = pts.map((p) => [R(p[0]), R(p[1])]);
            while (pts.length < 4) pts.unshift(pts[0]);
            n[id] = { x, y, side, show: 1, pts, hit };
            box[id] = [x + hit[0], y + hit[1], x + hit[0] + hit[2], y + hit[1] + hit[3]];
            const half = Math.max(ih, lw(id) / 2 + 3),
                hy = Math.max(ih, (rh || lh) / 2);
            vis[id] =
                side === "t"
                    ? [x - half, y - ih - 4 - lh, x + half, y + ih]
                    : side === "b"
                      ? [x - half, y - ih, x + half, y + ih + 2 + lh]
                      : [x - ih, y - hy, x + lx + (rw || lw(id)), y + hy];
        };
        const hitT = (id) => {
            const hwid = Math.max(22, lw(id) / 2 + 4);
            return [-hwid, -(ih + up + 1), hwid * 2, Math.max(44, ih + up + 1 + ih + 4)];
        };
        const hitB = (id) => {
            const hwid = Math.max(22, lw(id) / 2 + 4);
            return [-hwid, -(ih + 4), hwid * 2, Math.max(44, ih + 4 + ih + 2 + lh + 2)];
        };
        const hitR = (wd, hgt) => [-(ih + 8), -hgt / 2, Math.max(44, ih + 8 + wd), hgt];
        // north
        const dxk = Math.max(R(38 * u), (lw("whoami") + lw("history")) / 4 + 12);
        put("about", hx, y2, "r", hitR(lx + lw("about") + 6, 44), [
            [hx, hubTop],
            [hx, y2],
        ]);
        put("whoami", hx - dxk, y1, "t", hitT("whoami"), [
            [hx, y2],
            [hx, y1],
            [hx - dxk, y1],
        ]);
        put("history", hx + dxk, y1, "t", hitT("history"), [
            [hx, y2],
            [hx, y1],
            [hx + dxk, y1],
        ]);
        // west
        put("blog", bx, cy, "t", hitT("blog"), [
            [hubL, cy],
            [bx, cy],
        ]);
        if (wide)
            put("001", x001w + shift, cy, "t", hitT("001"), [
                [bx, cy],
                [x001w + shift, cy],
            ]);
        else {
            const dd = Math.max(46, R(48 * u));
            put("001", bx, cy + dd, "b", hitB("001"), [
                [bx, cy],
                [bx, cy + dd],
            ]);
        }
        // east: the painted slab face stays small, the box a finger gets is never under 44px high
        const pe = clamp(Math.min((yC - 44 - cy) / 1.5, (cy - 22 - pad - 20) / 1.5), 44, R(70 * u));
        const sh = Math.floor(clamp(Math.min(28 * u, pe - 14), 24, 40) / 4) * 4,
            notes = wide && pe >= 58;
        put("projects", px, cy, "t", hitT("projects"), [
            [hubR, cy],
            [px, cy],
        ]);
        ["sentiment", "a", "s", "w"].forEach((id, i) => {
            const ky = R(cy + (i - 1.5) * pe),
                shut = closedKind(id),
                fog = NODES[id].kind === "fog",
                h = fog && notes ? Math.max(sh, 36) : sh;
            put(
                id,
                kx,
                ky,
                "r",
                hitR(shut ? lx + fogLbl + slabW + 2 : lx + sentimentRow + 2, clamp(pe, 44, 56)),
                [
                    [px, cy],
                    [busX, cy],
                    [busX, ky],
                    [kx, ky],
                ],
                shut ? fogLbl + slabW : sentimentRow,
                shut ? h : lh,
            );
            if (shut) n[id].slab = { x: lx + fogLbl, w: slabW, h };
            if (fog) n[id].note = { x: n[id].x + lx + fogLbl, y: ky - h / 2, w: slabW, h };
        });
        // south
        const cxn = hubL + 6;
        put("contact", cxn, yC, "r", hitR(lx + lw("contact") + 6, 44), [
            [cxn, hubBot],
            [cxn, yC],
        ]);
        const yB = R((yC + yE) / 2);
        EXITS.forEach((id, i) => {
            if (exits === "stack") {
                const ex = pad + cell * (i + 0.5);
                put(
                    id,
                    ex,
                    yE,
                    "b",
                    [-cell / 2, -(ih + 4), cell, 44],
                    [
                        [cxn, yC],
                        [cxn, yB],
                        [ex, yB],
                        [ex, yE],
                    ],
                );
            } else {
                const ex = pad + ih + 6 + i * cell;
                put(
                    id,
                    ex,
                    yE,
                    "r",
                    [-(ih + 6), -22, cell, 44],
                    [
                        [cxn, yC],
                        [cxn, yB],
                        [ex, yB],
                        [ex, yE],
                    ],
                );
            }
        });
        // anything the tree holds that this figure has no place for (?stress) stays folded into its parent
        IDS.filter((id) => !n[id]).forEach((id) => {
            const par = NODES[id].parent,
                q = par === "hub" ? { x: hx, y: cy } : n[par] || { x: hx, y: cy };
            n[id] = {
                x: q.x,
                y: q.y,
                side: "r",
                show: 0,
                pts: [
                    [q.x, q.y],
                    [q.x, q.y],
                    [q.x, q.y],
                    [q.x, q.y],
                ],
                hit: [-22, -22, 44, 44],
            };
            box[id] = [q.x - 22, q.y - 22, q.x + 22, q.y + 22];
        });
        const nav = {
            hub: { ArrowUp: "about", ArrowLeft: "blog", ArrowRight: "projects", ArrowDown: "contact" },
            about: { ArrowDown: "hub", ArrowUp: "whoami", ArrowLeft: "whoami", ArrowRight: "history" },
            whoami: { ArrowRight: "history", ArrowDown: "about" },
            history: { ArrowLeft: "whoami", ArrowDown: "about" },
            blog: wide ? { ArrowRight: "hub", ArrowLeft: "001" } : { ArrowRight: "hub", ArrowDown: "001" },
            "001": wide ? { ArrowRight: "blog" } : { ArrowUp: "blog" },
            projects: { ArrowLeft: "hub", ArrowRight: "a", ArrowUp: "sentiment", ArrowDown: "w" },
            sentiment: { ArrowLeft: "projects", ArrowDown: "a" },
            a: { ArrowLeft: "projects", ArrowUp: "sentiment", ArrowDown: "s" },
            s: { ArrowLeft: "projects", ArrowUp: "a", ArrowDown: "w" },
            w: { ArrowLeft: "projects", ArrowUp: "s" },
            contact: { ArrowUp: "hub", ArrowDown: "mail", ArrowRight: "mail" },
            mail: { ArrowUp: "contact", ArrowRight: "linkedin" },
            linkedin: { ArrowUp: "contact", ArrowLeft: "mail", ArrowRight: "github" },
            github: { ArrowUp: "contact", ArrowLeft: "linkedin", ArrowRight: "resume" },
            resume: { ArrowUp: "contact", ArrowLeft: "github" },
        };
        return {
            proj: "map",
            compact: true,
            W,
            H,
            u: 1,
            s: 1,
            pan: false,
            nav,
            hub: { x: hubL + hw / 2, y: hubTop + hh / 2, w: hw, h: hh, variant: "full", sm: false },
            n,
            box,
            vis,
            treeY: 0,
            statusY: 0,
            h: H,
            hud: [],
            rects: null,
            ext: null,
            nostatus: false,
            noread: false,
            fits: hhMax >= 44,
            cz: {
                f,
                f2,
                lh,
                ico,
                lx,
                mk: 2 * R(clamp(12 * u, 12, 16) / 2),
                wide,
                tight,
                notes,
                tag,
                nomotd,
                exits,
                cap,
                nameF,
                sqz: sq === 1,
            },
        };
    }
    const lcache = { key: "", out: null };
    const layoutKey = (view) =>
        narrow()
            ? ["c", FRAME.W, FRAME.H].join(":")
            : [VIEWS[view].mode === "read" ? "r" : "m", root.clientWidth, stage.clientHeight, statusRows(), uiPx(), FINE.matches].join(":");
    const paneW = (vw) => Math.max(340, Math.min(0.3 * vw, 540 * UI)); // the same clamp as --pane-width: the home pane yields by being narrower, at every size
    function layout(view) {
        const key = layoutKey(view);
        if (lcache.key === key) return lcache.out;
        let out = null;
        if (narrow()) {
            out = compactLayout(FRAME.W || 360, FRAME.H || 300);
            out.edge = 0;
            out.rk = 1;
        } // the split frames: one figure for every view, map or file
        else {
            const vw = root.clientWidth,
                H = stage.clientHeight || 600,
                read = VIEWS[view].mode === "read",
                W = R(Math.min(vw, frameMax()) - paneW(vw));
            if (!read) out = mapLayout(W, H); // the real map, whatever the pointer. Always: it scales, then pans.
            if (!out) {
                const rk = UI;
                out = treeLayout(400, Math.floor(H / rk), false, true, read, rk > 1);
                out.rk = rk;
            }
            out.edge = out.proj === "map" ? W : R(400 * out.rk); // where the pane begins
        }
        lcache.key = key;
        lcache.out = out;
        return out;
    }
    function zoneRect(c, view) {
        const id = VIEWS[view].node;
        if (id === "hub") {
            const m = c.compact ? (c.cz.tight ? 2 : 5) : 8;
            return [c.hub.x - c.hub.w / 2 - m, c.hub.y - c.hub.h / 2 - m, c.hub.x + c.hub.w / 2 + m, c.hub.y + c.hub.h / 2 + m];
        } // in a tight window the frame hugs the portrait: the labels either side start 4px out
        let r = null;
        (c.proj === "map" ? [id].concat(KIDS[id]) : [id]).forEach((k) => {
            if (!c.n[k] || c.n[k].show < 0.5) return;
            const q = c.vis ? c.vis[k] : c.box ? c.box[k] : rectOf(k, c.n[k], GEO[c.proj] || GEO.tree, c.u || 1);
            r = r ? [Math.min(r[0], q[0]), Math.min(r[1], q[1]), Math.max(r[2], q[2]), Math.max(r[3], q[3])] : q;
        });
        if (!r) return null; // nothing of this region is on screen (the phone layout with the tree closed)
        if (c.compact) {
            // the compact figure: round what is painted, and never past the window
            const z = [Math.max(3, r[0] - 6), Math.max(3, r[1] - 5), Math.min(c.W - 3, r[2] + 6), Math.min(c.H - 3, r[3] + 5)],
                mine = [id].concat(KIDS[id]);
            for (const k of IDS) {
                // a neighbour whose icon only just pokes in over the top or under the foot (the squeezed figure): the frame steps back that much
                const q = c.vis[k];
                if (!q || mine.includes(k) || q[2] <= z[0] || q[0] >= z[2]) continue;
                if (q[3] > z[1] && q[3] - z[1] <= 8 && q[1] < z[1]) z[1] = q[3] + 1;
                else if (q[1] < z[3] && z[3] - q[1] <= 8 && q[3] > z[3]) z[3] = q[1] - 1;
            }
            return z;
        }
        return c.proj === "map" ? [r[0] - 8, r[1] - 6, r[2] + 8, r[3] + 6] : [r[0] - 8, r[1], r[2] + 8, r[3]]; // in the rail the frame is the row itself: it never runs through the rows above and below
    }

    /* ---------------- render ---------------- */
    const bez = (x1, y1, x2, y2) => {
        const cx = 3 * x1,
            bx = 3 * (x2 - x1) - cx,
            ax = 1 - cx - bx,
            cy = 3 * y1,
            by = 3 * (y2 - y1) - cy,
            ay = 1 - cy - by;
        const fx = (t) => ((ax * t + bx) * t + cx) * t,
            fy = (t) => ((ay * t + by) * t + cy) * t,
            dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
        return (x) => {
            let t = x;
            for (let i = 0; i < 8; i++) {
                const e = fx(t) - x,
                    d = dx(t);
                if (Math.abs(e) < 1e-4 || !d) break;
                t -= e / d;
            }
            return fy(Math.max(0, Math.min(1, t)));
        };
    };
    const ease = bez(0.2, 0.8, 0.2, 1),
        easeWalk = bez(0.45, 0, 0.55, 1);
    // a fold only ever slides the portrait; the nodes cut from one projection to the other while they are powered down
    function mixHub(A, B, t, swapped) {
        const f = (A.rk || 1) / (B.rk || 1); // the rail is scaled as one piece: where the portrait came from, in the units of where it is going
        return {
            proj: B.proj,
            W: B.W,
            H: B.H,
            u: B.u,
            rk: B.rk,
            ext: B.ext,
            pan: B.pan,
            nav: B.nav,
            rects: B.rects,
            hud: B.hud,
            hub: {
                x: lerp(A.hub.x * f, B.hub.x, t),
                y: lerp(A.hub.y * f, B.hub.y, t),
                w: lerp(A.hub.w * f, B.hub.w, t),
                h: lerp(A.hub.h * f, B.hub.h, t),
                variant: B.hub.variant,
                sm: B.hub.sm,
            },
            n: swapped ? B.n : A.n,
        };
    }
    function polyAt(pts, f) {
        let total = 0;
        const seg = [];
        for (let i = 1; i < pts.length; i++) {
            const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
            seg.push(d);
            total += d;
        }
        if (!total) return pts[0];
        let want = total * f;
        for (let i = 0; i < seg.length; i++) {
            if (want <= seg[i] || i === seg.length - 1) {
                const k = seg[i] ? Math.min(1, want / seg[i]) : 0;
                return [lerp(pts[i][0], pts[i + 1][0], k), lerp(pts[i][1], pts[i + 1][1], k)];
            }
            want -= seg[i];
        }
        return pts[pts.length - 1];
    }
    const posOf = (id, c) => (id === "hub" ? [c.hub.x, c.hub.y] : [c.n[id].x, c.n[id].y]);
    // the polyline the player walks from a to b, plus where along it each node sits
    function routePoly(a, b, c) {
        const r = route(a, b),
            pts = [],
            marks = [];
        r.up.forEach((id) => {
            for (let i = 3; i >= 0; i--) pts.push(c.n[id].pts[i]);
            marks.push([pts.length - 1, NODES[id].parent]);
        });
        r.down.forEach((id) => {
            pts.push(...c.n[id].pts);
            marks.push([pts.length - 1, id]);
        });
        if (!pts.length) pts.push(posOf(a, c));
        let total = 0;
        const cum = [0];
        for (let i = 1; i < pts.length; i++) {
            total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
            cum.push(total);
        }
        return { pts, stops: marks.map(([i, id]) => ({ f: total ? cum[i] / total : 1, id })) };
    }
    function render(hubOnly) {
        const c = state.cur;
        hubEl.style.transform = `translate(${R(c.hub.x - c.hub.w / 2)}px,${R(c.hub.y - c.hub.h / 2)}px)`;
        hubEl.style.setProperty("--mw", R(c.hub.w) + "px");
        hubEl.style.setProperty("--mh", R(c.hub.h) + "px");
        hubEl.dataset.variant = c.hub.variant;
        hubEl.classList.toggle("sm", !!c.hub.sm);
        if (hubOnly) return;
        for (const id of IDS) {
            const n = c.n[id],
                el = els[id];
            el.style.transform = `translate(${R(n.x)}px,${R(n.y)}px)`;
            el.style.opacity = n.show.toFixed(2);
            el.style.visibility = n.show < 0.05 ? "hidden" : "visible";
            el.dataset.side = n.side;
            if (c.compact) {
                const h = n.hit || [-22, -22, 44, 44],
                    st = el.style;
                st.setProperty("--hl", R(h[0]) + "px");
                st.setProperty("--ht", R(h[1]) + "px");
                st.setProperty("--hw", R(h[2]) + "px");
                st.setProperty("--hh", R(h[3]) + "px");
                if (n.slab) {
                    st.setProperty("--sx", n.slab.x + "px");
                    st.setProperty("--sw", n.slab.w + "px");
                    st.setProperty("--sh", n.slab.h + "px");
                }
            }
            const d = "M" + n.pts.map((p) => R(p[0]) + 0.5 + " " + (R(p[1]) + 0.5)).join("L");
            let len = 0;
            for (let i = 1; i < 4; i++) len += Math.hypot(n.pts[i][0] - n.pts[i - 1][0], n.pts[i][1] - n.pts[i - 1][1]);
            roads[id].setAttribute("d", d);
            roads[id].style.opacity = n.show.toFixed(2);
            roads[id].style.setProperty("--len", R(len));
        }
        placeCue();
    }
    // the first slab wears its verb until the first scan lands: the label sits on the face of the slab
    function placeCue() {
        const c = state.cur,
            cue = $("#mapcue"),
            id = FOGIDS.find((k) => !scanned.has(k)),
            q = c && id && c.proj === "map" && c.n[id].show > 0.5 ? c.n[id].note : null;
        cue.classList.toggle("off", !q);
        if (q) cue.style.transform = `translate(${R(q.x + q.w / 2)}px,${R(q.y + q.h / 2)}px) translate(-50%,-50%)`;
    }
    function applyStageVars(c) {
        const map = c.proj === "map",
            u = map ? c.u : 1,
            g = map ? GEO.map : GEO.tree,
            set = (k, v) => stage.style.setProperty(k, v);
        const z = c.compact ? c.cz : null;
        ["wide", "notes", "tag", "nomotd", "sqz"].forEach((k) => stage.classList.toggle(k, !!(z && z[k])));
        stage.classList.toggle("noext", !!z && z.exits !== "row");
        stage.classList.toggle("nocap", !!z && z.cap === "none");
        root.classList.toggle("tightmap", !!z && !!z.tight);
        $(".caption", monitor).textContent = z && z.cap === "short" ? "pfp.png" : CAPTION;
        if (z) {
            // the compact figure hands the stylesheet its own sizes: nothing scales, the world unit is 1
            set("--u", "1");
            set("--f", z.f + "px");
            set("--f2", z.f2 + "px");
            set("--lh", z.lh + "px");
            set("--ico", z.ico + "px");
            set("--isw", "1");
            set("--lx", z.lx + "px");
            set("--mk", z.mk + "px");
            set("--mh", 2 * R(z.mk * 0.2) + "px");
            hubEl.style.setProperty("--nf", z.nameF + "px");
            app.classList.remove("nostatus", "noread", "pan", "nols", "rail-scrolls");
            const ro0 = $("#readout");
            if (ro0.parentNode !== stage) stage.insertBefore(ro0, $(".rail-motd", stage));
            root.style.setProperty("--rk", "1");
            $("#sizer").style.top = "0px";
            stage.scrollTop = 0;
            return;
        }
        // every length the stylesheet needs, as whole pixels: icons stay odd (they centre on a 1px road), line heights and the marker even
        const ico = map ? 2 * Math.floor((g.ico * u) / 2) + 1 : g.ico,
            ih = Math.floor(ico / 2),
            lh = 2 * R(11 * u),
            mk = map ? 2 * R((g.mk * u) / 2) : g.mk;
        set("--u", String(u));
        set("--f", R(14 * u) + "px");
        set("--lh", lh + "px");
        set("--ico", ico + "px");
        set("--isw", ico >= 33 ? "2" : "1");
        set("--lx", ih + R(6 * u) + "px");
        set("--lt", ih + R(10 * u) + lh + "px");
        set("--nx", R(g.nx * u) + "px");
        set("--ny", R(g.ny * u) + "px");
        set("--mk", mk + "px");
        set("--mh", 2 * R(mk * 0.2) + "px");
        set("--tree-y", c.treeY + "px");
        set("--status-y", c.statusY + "px");
        set("--ls-y", (c.lsY || 0) + "px");
        set("--motd-y", (c.motdY || 0) + "px");
        if (c.fw) set("--fw", c.fw + "px");
        if (c.fogw) {
            set("--fogw", c.fogw + "px");
            set("--fogh", c.fogh + "px");
        }
        app.classList.toggle("nostatus", !!c.nostatus);
        app.classList.toggle("noread", !!c.noread);
        app.classList.toggle("pan", !!c.pan);
        // the readout strip: on the stage, or, where the layout had no row for it, in the title bar
        const ro = $("#readout"),
            inBar = map && !!c.noread,
            home = inBar ? $(".titlebar .left") : stage;
        if (ro.parentNode !== home) {
            if (inBar) home.append(ro);
            else stage.insertBefore(ro, $(".rail-motd", stage));
        }
        // the rail (the reading views, and the whole site on a touch screen from 1024 wide) is laid out at 14px and scaled as
        // one piece by the interface scale, so its tree is the same size as the page it stands beside
        const rk = map ? 1 : c.rk || 1;
        root.style.setProperty("--rk", String(rk));
        root.style.setProperty("--rail-width", R(400 * rk) + "px");
        app.classList.toggle("nols", c.proj === "tree" && !!c.nols);
        $("#sizer").style.top = (c.proj === "tree" ? R(c.h * rk) - 1 : 0) + "px";
        railCue();
    }

    /* ---------------- the split frames: which way the split runs, how big the map window is, whether it has to fold ---------------- */
    const probe = $("#probe");
    function insets() {
        const cs = getComputedStyle(probe);
        return {
            t: parseFloat(cs.paddingTop) || 0,
            r: parseFloat(cs.paddingRight) || 0,
            b: parseFloat(cs.paddingBottom) || 0,
            l: parseFloat(cs.paddingLeft) || 0,
        };
    }
    // returns true when the frame changed kind (desk to split or back)
    function frameSync() {
        const was = FRAME.mode,
            mode = frameMode(),
            ins = insets();
        const vw = root.clientWidth || window.innerWidth,
            vh = window.innerHeight,
            full = KB.on && KB.full ? KB.full : vh; // the shape is read without the keyboard
        FRAME.mode = mode;
        FRAME.tall = mode === "side" && full >= 600;
        FRAME.vw = vw;
        FRAME.vh = vh;
        root.classList.toggle("fat", mode !== "desk" || COARSE.matches);
        if (mode !== "stack") app.classList.remove("lowpane");
        if (mode !== "side") app.classList.remove("slim");
        if (mode === "desk") {
            delete app.dataset.split;
            delete app.dataset.map;
            delete app.dataset.pos;
            app.classList.remove("tall");
            FRAME.forced = FRAME.soft = FRAME.duck = FRAME.term = false;
            if (was !== mode) letGo();
            return was !== mode;
        }
        app.dataset.split = mode;
        app.classList.toggle("tall", FRAME.tall);
        app.dataset.pos = mode === "stack" ? "bottom" : "top"; // the bottom map is a portrait arrangement
        if (mode !== "stack") FRAME.term = false;
        let W,
            H,
            forced,
            soft = false;
        if (mode === "stack") {
            // Two fifths of the height, and never less than the figure needs. On a short phone that used to be a flat 300px,
            // which left the page a 176px slot at 320x568: now the figure is set closer first (compactLayout's squeeze) and the
            // map takes only what that needs, 4px at a time. A wide window gives the figure more height, or it is all roads.
            W = vw - ins.l - ins.r;
            let mh = clamp(R(full * 0.4), 264, 620);
            if (W >= 600) mh = clamp(Math.max(mh, Math.min(R(full * 0.46), R(W * 0.52))), 264, 620);
            while (mh < 300 && W >= 300 && !compactLayout(W, mh).fits) mh += 4;
            root.style.setProperty("--map-h", mh + "px");
            // what is left for the page. Under 150px the map waits folded until the map button asks for it (soft); under 64px,
            // or with the keyboard up, there is no room to ask for.
            const left = vh - (44 + ins.t) - (48 + ins.b) - mh;
            H = mh;
            forced = left < 64 || W < 300 || KB.on;
            soft = left < 150;
            app.classList.toggle("lowpane", left < 320);
            if (left >= 320) FRAME.duck = false;
        } else {
            const pw = vw >= 1000 ? clamp(R(vw * 0.4), 400, 520) : R(vw * 0.54) - R(ins.l / 2),
                need = 321 + ins.l; // the figure is fitted for 320 and up: the map takes that from the page while the page keeps 300
            let mw = Math.max(vw - pw, Math.min(need, vw - 300));
            if (mw < need && vw - need >= 232) {
                mw = need;
                soft = true;
            } // a small phone on its side has no 300 to leave the page: the page keeps the screen until the map button asks, and then the map takes its 320
            root.style.setProperty("--map-w", mw + "px");
            FRAME.duck = false;
            app.classList.toggle("slim", !FRAME.tall && vw - mw < 340); // the page column (and the bar at its head) is under 340 while the map is out
            W = mw - ins.l - 1;
            H = FRAME.tall ? full - (44 + ins.t) - (48 + ins.b) : full - ins.t - ins.b;
            forced = H < 250 || W < 320 || KB.on;
        }
        FRAME.forced = forced;
        FRAME.soft = soft && !forced;
        if (!forced || !FRAME.W) {
            FRAME.W = Math.max(280, W);
            FRAME.H = Math.max(240, H);
        } // the folded strip keeps the last good figure
        applyMapMode(true);
        const sig = frameSig();
        if (sig !== FRAME.sig) {
            FRAME.sig = sig;
            letGo();
        } // the frame moved under the finger: nothing stays held
        return was !== mode;
    }
    const frameSig = () => [FRAME.vw, FRAME.vh, FRAME.mode, app.dataset.pos, app.dataset.map].join();
    // the fold arrows point the way the map will go: up to the bar when it sits on top, down to the prompt when it sits at the bottom
    function mapGlyphs() {
        const full = app.dataset.map === "full",
            low = app.dataset.pos === "bottom",
            side = app.dataset.split === "side";
        $("#mapbtn").setAttribute("aria-expanded", String(full));
        $("#mapbtn").setAttribute("aria-label", full ? "Fold the map" : "Show the map");
        $("#mapv").textContent = side ? (full ? "\u25C2" : "\u25B8") : full !== low ? "\u25B4" : "\u25BE";
        $("#stripv").textContent = side ? "\u25B8" : low ? "\u25B4" : "\u25BE";
    }
    // the map window is whole on a map view and folds to its strip for a file, for the keyboard and where there is no room.
    // The map button overrides that, per kind of view, for the rest of the visit.
    function applyMapMode(quiet) {
        if (!narrow()) return;
        const mode = VIEWS[state.view].mode,
            asked = FRAME.user[mode];
        const want =
            FRAME.forced || FRAME.term || (FRAME.soft && asked !== "full")
                ? "strip"
                : asked || (mode === "read" || FRAME.duck ? "strip" : "full");
        if (app.dataset.map === want) {
            mapGlyphs();
            return;
        }
        const ae = document.activeElement; // the map button travels with the map: the focus goes with it
        if (ae && ae.id === (want === "strip" ? "mapbtn" : "stripbtn"))
            later(() => {
                const b = $(want === "strip" ? "#stripbtn" : "#mapbtn");
                if (document.activeElement === ae || document.activeElement === document.body) b.focus({ preventScroll: true });
            }, 0);
        if (!quiet && !calm()) {
            app.classList.add("anim");
            clearTimeout(FRAME.t);
            FRAME.t = later(() => {
                app.classList.remove("anim");
                onResize();
            }, 360);
        }
        app.dataset.map = want;
        FRAME.sig = frameSig(); // this change lets go below: the look when the fold has landed must not do it again, under a finger that is down by then
        mapGlyphs();
        letGo();
        renderStrip(want === "strip" && !quiet);
        sayMove();
        if (want === "full") hintSoon(700); // the map is back on screen: whoever has not been told its two verbs is told now
        if (want === "full" && !state.secret && !TOUR.on && scanned.size === FOGIDS.length)
            later(() => {
                if (onMap() && !state.tw) secret();
            }, 700); // and a last scan made while it was away gets its answer
    }
    // THE MAP DUCKS. Where a full map leaves the page a short slot (a small phone, a browser with its bars up), reading down the
    // page folds the map to its strip and the page takes the room; coming back to the top of the page brings the map back. Only
    // a hand does this (a drag, a wheel, a key): the page scrolling itself to a scanned row does not. Asking for the map with
    // the map button keeps it for the rest of the visit. The page only ever grows or shrinks at its foot, so no line moves.
    function duckSync() {
        const now = clock();
        if (
            app.dataset.split !== "stack" ||
            !app.classList.contains("lowpane") ||
            FRAME.forced ||
            FRAME.soft ||
            FRAME.term ||
            FRAME.user.map ||
            VIEWS[state.view].mode !== "map"
        )
            return;
        if (
            now - DUCK.user > 2600 ||
            now - DUCK.prog < 900 ||
            now - DUCK.t < 500 ||
            HOLD.id ||
            state.tw ||
            app.classList.contains("title") ||
            app.classList.contains("booting")
        )
            return;
        const st = pane.scrollTop;
        if (!FRAME.duck && st > 40) {
            FRAME.duck = true;
            DUCK.t = now;
            applyMapMode();
        } else if (FRAME.duck && st <= 0) {
            FRAME.duck = false;
            DUCK.t = now;
            applyMapMode();
        }
    }
    function toggleMap() {
        if (!narrow()) return;
        if (FRAME.forced || FRAME.term) {
            if (app.classList.contains("term-open") && !KB.on) closeTerm();
            else say("map: no room");
            return;
        }
        if (FRAME.duck) {
            // the map ducked under a page being read: asking for it back is going back to the top of the page
            FRAME.duck = false;
            DUCK.t = DUCK.prog = clock();
            pane.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" });
            applyMapMode();
            SFX.play("tx");
            if (state.cur && !state.tw) later(packets, 0);
            return;
        }
        const mode = VIEWS[state.view].mode;
        FRAME.user[mode] = app.dataset.map === "full" ? "strip" : "full";
        if (mode === "map" && FRAME.user.map === "full" && !FRAME.soft) FRAME.user.map = null; // a whole map on a map view is how things stand anyway: nothing to remember, and the map may duck again
        applyMapMode();
        SFX.play("tx");
        if (state.cur && !state.tw) later(packets, 0);
    }
    // the strip the map folds to: the road from the portrait to where the marker stands, as crumbs. The marker is on the last one.
    function renderStrip(fresh) {
        if (!narrow()) return;
        const ids = chain(state.tw ? state.tw.b : state.at).reverse();
        $("#crumbs").innerHTML = ids
            .map((id, i) => {
                const last = i === ids.length - 1,
                    n = NODES[id],
                    lbl = id === "hub" ? "~" : n.short || n.label,
                    view = id === "hub" ? "home" : n.view,
                    inner = `<span class="vis">${lbl}</span>`;
                return (
                    (i ? '<i class="seg"></i>' : "") +
                    (last ? `<i class="mk${fresh && !calm() ? " in" : ""}"></i>` : "") +
                    (last || !view
                        ? `<span class="cr${last ? " cur" : ""}">${inner}</span>`
                        : `<a class="cr" href="${VIEWS[view].url}" data-node="${id}">${inner}</a>`)
                );
            })
            .join("");
        crumbFit();
    }
    function crumbFit() {
        const c = $("#crumbs");
        if (!c.clientWidth || !c.clientHeight) return;
        while ((c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1) && c.children.length > 2) {
            c.firstElementChild.remove();
            if (c.firstElementChild.classList.contains("seg")) c.firstElementChild.remove();
        }
    }

    // a rail taller than its window scrolls: a fade and a mark at its foot say so until the end of it is on screen
    function railCue() {
        app.classList.toggle(
            "rail-scrolls",
            !!state.cur && app.dataset.proj === "tree" && !narrow() && stage.scrollHeight - stage.clientHeight - stage.scrollTop > 6,
        );
    }

    /* ---------------- the camera: a smooth push toward the region you arrive in. The HUD plates do not move. ---------------- */
    // One transform on #world: { k, x, y }. On a stage the figure fits, it pushes in on the region you arrive in. On a stage it
    // does not fit, k stays 1 and x, y are the pan: dragged by hand, or moved by the camera so the marker is never off screen.
    const CAM = { k: 1, x: 0, y: 0, until: 0, glide: false }; // glide: the camera is on its way
    // the translate range that keeps the figure on the stage, or, where it is larger than the stage, keeps the stage covered.
    // A panning stage only pans the way it has to: an axis the figure fits on stays where the layout centred it.
    function clampCam(c, cam) {
        const e = c.ext;
        if (c.proj !== "map" || !e) return { k: 1, x: 0, y: 0 };
        const k = cam.k,
            ax = c.W - 16 - e[2] * k,
            bx = 16 - e[0] * k,
            ay = c.H - 14 - e[3] * k,
            by = 14 - e[1] * k;
        const fitsX = c.pan && (e[2] - e[0]) * k <= c.W - 32,
            fitsY = c.pan && (e[3] - e[1]) * k <= c.H - 28;
        return {
            k,
            x: fitsX ? 0 : R(Math.max(Math.min(ax, bx), Math.min(Math.max(ax, bx), cam.x))),
            y: fitsY ? 0 : R(Math.max(Math.min(ay, by), Math.min(Math.max(ay, by), cam.y))),
        };
    }
    // nav: the search below tries up to six pushes over a 49 by 49 grid of offsets against every box of the map (1 to 2ms, and a
    // few scavenges, for blog and about at 1728 wide), and it ran inside the arrival frame. Its answer depends only on the figure
    // (a layout object is never changed once made), the view, `only` and reduced motion, so it is kept on the figure, and
    // tweenJob asks for it half way through the walk, in a quiet frame, so the arrival frame finds it ready.
    function camFor(c, view, only) {
        // only: try this one push and nothing else (the layout asks whether a spread can be pushed at all)
        if (narrow() || c.proj !== "map" || !c.rects) return { k: 1, x: 0, y: 0 };
        const memo = c.camMemo || (c.camMemo = {}),
            mk = view + "|" + (only || 0) + "|" + (calm() ? 1 : 0),
            m = memo[mk] || (memo[mk] = camSearch(c, view, only));
        return { k: m.k, x: m.x, y: m.y };
    }
    function camSearch(c, view, only) {
        const none = { k: 1, x: 0, y: 0 };
        if (narrow() || c.proj !== "map" || !c.rects) return none;
        const z = zoneRect(c, view);
        if (!z) return none;
        const f = [(z[0] + z[2]) / 2, (z[1] + z[3]) / 2],
            sc = [c.W / 2, c.H / 2];
        if (c.pan)
            return clampCam(c, {
                k: 1,
                x: sc[0] - f[0],
                y: Math.max(sc[1] - f[1], Math.min(6 - (z[1] - 20 * Math.max(1, c.u || 1)), c.H - 14 - z[3])),
            }); // panning stage: no push, bring the region to the middle with its caption on stage
        if (calm() || VIEWS[view].node === "hub") return none;
        const offHud = (q, pad) => c.hud.every((h) => q[2] < h[0] - pad || q[0] > h[2] + pad || q[3] < h[1] - pad || q[1] > h[3] + pad);
        const at = (r, cam) => [r[0] * cam.k + cam.x, r[1] * cam.k + cam.y, r[2] * cam.k + cam.x, r[3] * cam.k + cam.y];
        const inStage = (q, m) => q[0] >= m && q[1] >= m && q[2] <= c.W - m && q[3] <= c.H - m,
            zc = [z[0], z[1] - 20 * Math.max(1, c.u || 1), z[2], z[3]]; // the region with its caption
        // push in on the region by k, starting a third of the way toward the middle of the stage, then take the nearest
        // offset (3px grid) that passes: the region and its frame are whole, nothing sits half under a plate, and every node of
        // the map is still on the stage. A push that would crop anything is not taken: the next smaller one is tried, and a
        // stage with no room at all keeps the camera still.
        const push = (k) => {
            const b0 = clampCam(c, { k, x: f[0] * (1 - k) + 0.3 * (sc[0] - f[0]), y: f[1] * (1 - k) + 0.3 * (sc[1] - f[1]) }),
                bx = b0.x,
                by = b0.y; // the figure inside its bounds first
            let best = null,
                bd = 1e9;
            for (let dy = -72; dy <= 72; dy += 3)
                for (let dx = -72; dx <= 72; dx += 3) {
                    const dd = Math.abs(dx) + Math.abs(dy);
                    if (dd >= bd) continue;
                    const cam = { k, x: R(bx + dx), y: R(by + dy) };
                    if (!inStage(at(z, cam), 3) || !offHud(at(zc, cam), 2)) continue;
                    if (
                        !c.rects.every((r) => {
                            const p = at(r, cam);
                            return offHud(p, 8) && inStage(p, 8);
                        })
                    )
                        continue; // 8: the plates' shadow, and clear air at the stage edge
                    best = cam;
                    bd = dd;
                }
            return best;
        };
        for (const k of only ? [only] : [1.16, 1.12, 1.09, 1.07, 1.05, 1.03]) {
            const cam = push(k);
            if (cam) return cam;
        }
        return none;
    }
    function setCam(cam, anim) {
        if (cam.k === CAM.k && cam.x === CAM.x && cam.y === CAM.y) return;
        CAM.k = cam.k;
        CAM.x = cam.x;
        CAM.y = cam.y;
        world.classList.toggle("cam", !!anim && !calm());
        world.style.transform = cam.k === 1 && !cam.x && !cam.y ? "" : `translate(${cam.x}px,${cam.y}px) scale(${cam.k})`;
        CAM.glide = !!anim && !calm();
        if (CAM.glide) {
            CAM.until = clock() + 540;
            addJob(camJob);
        }
        C.boxDirty = true;
        C.slotDirty = true;
        addJob(cursorJob);
    }
    // keep a world rect on the stage and out from under the plates: the smallest move that does it, in the camera's own time
    // Only a panning stage needs it: everywhere else the whole figure is on the stage at every camera position.
    function camFollow(r, anim) {
        const c = state.cur;
        if (!c || c.proj !== "map" || !c.pan || !c.ext || narrow() || !r) return;
        const k = CAM.k,
            m = 26;
        let x = CAM.x,
            y = CAM.y;
        const q = () => [r[0] * k + x, r[1] * k + y, r[2] * k + x, r[3] * k + y];
        let b = q();
        if (b[0] < m) x += m - b[0];
        else if (b[2] > c.W - m) x -= b[2] - (c.W - m);
        if (b[1] < m) y += m - b[1];
        else if (b[3] > c.H - m) y -= b[3] - (c.H - m);
        b = q();
        for (const h of c.hud)
            if (b[2] > h[0] - 8 && b[0] < h[2] + 8 && b[3] > h[1] - 8 && b[1] < h[3] + 8)
                y += h[1] < c.H / 2 ? h[3] + 10 - b[1] : h[1] - 10 - b[3];
        if (x === CAM.x && y === CAM.y) return; // already in view: leave the camera where the hand put it
        setCam(clampCam(c, { k, x, y }), anim);
    }
    const nodeRect = (id, c) =>
        id === "hub"
            ? [c.hub.x - c.hub.w / 2, c.hub.y - c.hub.h / 2, c.hub.x + c.hub.w / 2, c.hub.y + c.hub.h / 2]
            : c.box && c.box[id]
              ? c.box[id]
              : rectOf(id, c.n[id], GEO[c.proj] || GEO.tree, c.u || 1);
    function camJob(now) {
        C.boxDirty = true;
        addJob(cursorJob);
        if (CAM.glide && now < CAM.until) return true;
        CAM.glide = false;
        if (redraw.settle) redraw.settle(); // the monitor's layers are drawn afresh once, at the scale the camera came to rest at
        return false;
    }
    // The terminal drawer covers the lower half of the stage. When a typed command points at something under it (the contact
    // walk, the roads `ls` pulses, what `cat` and `status` point at), the camera lifts the map just far enough to show it, in
    // its own time, and sets it back down when the drawer closes. termPeek(null) is the way back.
    const PEEK = { on: false };
    function termPeek(ids) {
        const c = state.cur;
        if (!ids) {
            if (!PEEK.on) return;
            PEEK.on = false;
            if (c && c.proj === "map" && !state.tw) {
                setCam(camFor(c, state.view), true);
                camFollow(nodeRect(state.at, c), true);
            }
            return;
        }
        if (
            !app.classList.contains("term-open") ||
            !c ||
            c.proj !== "map" ||
            narrow() ||
            app.dataset.mode !== "map" ||
            app.classList.contains("title")
        )
            return;
        const rs = ids.filter((id) => id === "hub" || (c.n[id] && c.n[id].show > 0.5)).map((id) => nodeRect(id, c));
        if (!rs.length) return;
        const r = rs.reduce((a, q) => [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.max(a[2], q[2]), Math.max(a[3], q[3])]);
        const vis = Math.max(120, $(".termclip").getBoundingClientRect().top - stage.getBoundingClientRect().top - 16),
            k = CAM.k; // stage height left above the drawer
        let y = CAM.y;
        if (r[3] * k + y > vis) y -= r[3] * k + y - vis;
        if (r[1] * k + y < 12) y = 12 - r[1] * k; // taller than the gap: its top wins
        if (R(y) === CAM.y) return;
        PEEK.on = true;
        setCam({ k, x: CAM.x, y: R(y) }, true);
    }
    // a 2px knock on the map. Never while the camera is on its way: on top of a glide it is a hitch.
    function jolt() {
        if (calm()) return;
        if (CAM.glide) {
            stage.classList.remove("jolt");
            restart(root, "kick");
        } else restart(stage, "jolt", root, "kick");
        later(() => {
            stage.classList.remove("jolt");
            root.classList.remove("kick");
        }, 260);
    }

    /* ---------------- the player and the zone frame ---------------- */
    const trailEls = $$("#trail i"),
        trailPts = [];
    let lastP = null;
    function setPlayer(p) {
        player.style.transform = `translate(${R(p[0])}px,${R(p[1])}px)`;
        if (lastP) {
            const dx = p[0] - lastP[0],
                dy = p[1] - lastP[1];
            if (Math.abs(dx) + Math.abs(dy) > 0.6)
                player.style.setProperty("--face", (Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 180) : dy > 0 ? 90 : 270) + "deg");
        }
        lastP = p;
    }
    function drawTrail(p) {
        trailPts.unshift(p);
        if (trailPts.length > 40) trailPts.pop();
        trailEls.forEach((el, i) => {
            const q = trailPts[(i + 1) * 3];
            if (!q) {
                el.style.opacity = 0;
                return;
            }
            const k = i < 4 ? 1 : i < 8 ? 0.67 : 0.34;
            el.style.transform = `translate(${R(q[0])}px,${R(q[1])}px) scale(${k})`;
            el.style.opacity = (0.85 - i * 0.065).toFixed(2);
        });
    }
    function clearTrail() {
        trailPts.length = 0;
        trailEls.forEach((el) => {
            el.style.opacity = 0;
        });
    }
    function placeZone(anim) {
        const r = zoneRect(state.cur, state.view);
        if (!r) {
            zone.classList.add("off");
            return;
        }
        zone.style.transform = `translate(${R(r[0])}px,${R(r[1])}px)`;
        zone.style.width = R(r[2] - r[0]) + "px";
        zone.style.height = R(r[3] - r[1]) + "px";
        $("#zonelbl").textContent = VIEWS[state.view === "missing" ? "home" : state.view].path; // the address of a missing file is long, and the marker is at home
        zone.classList.remove("off");
        if (anim && !calm()) restart(zone, "in");
    }
    // nav: only the stops whose tabindex is really changing are written. Writing the same value again on the stop that has
    // the focus (every arrival by a click does) made the browser check it could still be focused: a style and layout flush.
    function setRove(id) {
        const put = (el, v) => {
            if (el.getAttribute("tabindex") !== String(v)) el.tabIndex = v;
        };
        for (const k of IDS) put(els[k], k === id ? 0 : -1);
        put(els.hub, id === "hub" ? 0 : -1);
    }
    function stampFull(dd, full, was) {
        dd.classList.toggle("full", full);
        if (full && !was && !calm() && !state.first) {
            restart(dd, "stamp");
            later(() => dd.classList.remove("stamp"), 600);
        }
    }
    function markSeen(view) {
        const was = seen.size;
        if (!IDLE.on) {
            seen.add(view);
            store.set("bz-seen", JSON.stringify(Array.from(seen)));
        } // attract mode looks around without counting it as yours
        for (const id of IDS) {
            const n = NODES[id],
                on = !!n.view && !closedKind(id) && seen.has(n.view);
            els[id].classList.toggle("seen", on);
            roads[id].classList.toggle("seen", on || n.kind === "exit" || !!n.cmd || scanned.has(id));
        }
        const cnt = PLACES.filter((v) => seen.has(v)).length,
            all = PLACES.length,
            txt = `${cnt}/${all}`;
        const dd = $("#r-seen"),
            wasFull = dd.classList.contains("full");
        if (dd.textContent !== txt) {
            dd.textContent = txt;
            if (was && !calm() && !state.first) restart(dd, "flash");
        }
        stampFull(dd, cnt === all, wasFull || state.first);
    }
    // where the marker stands. quiet = no fanfare (first paint, resize); walk = a step along the roads that did not change the page
    // nav: what an arrival leaves for the frame after it. When the fog canvas already stands where this figure wants it
    // (FOG.n: it was laid out for these very nodes, at the fold's cut or at the arrival before), laying it out again moves
    // nothing: it only redraws the canvas and wakes the fog's own job, about 0.5ms of script in the arrival frame. That
    // runs one frame later. A quiet arrival (first paint, a resize, reduced motion) moves the figure, and a tween cut short
    // before its fold never laid the fog out: those still do it at once. The packets are NOT put off with it: started a
    // frame late (even on the arrival frame's clock) they left a phone at 3x with one column of a fog slab sampled
    // differently once everything had settled, so they start in the arrival frame as they always did.
    function lateJob() {
        fogLayout();
        return false;
    }
    function arrive(id, quiet, walk) {
        const c = state.cur;
        state.at = id;
        const held = BOOT.hold || app.classList.contains("title") || app.classList.contains("booting"); // the title card owns the camera until the map has been drawn
        // nav: the arrival's restarts (the node or the portrait, the zone frame, the jolt and the kick) share one style flush
        restartTogether(() => {
            if (id === "hub") {
                player.classList.add("dock");
                if (!quiet && !calm()) restart(monitor, "hit");
            } else {
                player.classList.remove("dock");
                setPlayer(posOf(id, c));
                if (!quiet && !calm()) restart(els[id], "arrive");
            }
            player.classList.remove("hide");
            if (!walk) {
                clearTrail();
                if (!held) setCam(camFor(c, state.view), !quiet);
                placeZone(!quiet);
                if (quiet || FOG.n !== c.n) {
                    loop.jobs.delete(lateJob);
                    fogLayout();
                } else addJob(lateJob);
                packets();
                if (!quiet) jolt();
            }
        });
        if (!held) camFollow(nodeRect(id, c), !quiet); // wherever the marker stops, it stops on screen
        if (!held && !quiet && app.classList.contains("term-open")) termPeek(id === "hub" ? [id] : [id].concat(KIDS[id])); // and in sight above the open drawer
        setRove(id);
        showLoc(id);
        renderStrip(!quiet);
        if (C.tgt && C.kind !== "deny") setTag(tagFor(C.tgt)); // hop counts are relative to where the player now stands
        pendSync();
        if (!quiet) SFX.play(walk ? "step" : "arrive");
        // the last scan may have happened where there is no map to show it on (the reading rail): the roads run home once there is
        if (!walk && !state.secret && !TOUR.on && scanned.size === FOGIDS.length && onMap())
            later(() => {
                if (onMap() && !state.tw) secret();
            }, 700);
    }
    // One location in the HUD. loc is the page, the same path the title bar, the prompt and the zone frame show. When the marker
    // stands somewhere else (it walked the roads without opening anything, or it is at contact, which is not a page), a second
    // field, at, says where; it is gone again as soon as the two agree.
    function showLoc(at) {
        const off = at !== VIEWS[state.view].node;
        $("#r-loc").textContent = VIEWS[state.view].path;
        $("#r-atw").hidden = !off;
        $("#r-at").textContent = off ? NODES[at].path : "";
    }
    const onMap = () => !!state.cur && state.cur.proj === "map" && (narrow() ? mapShown() : app.dataset.mode === "map");
    // the focus goes where the marker goes: after esc, a number key, a click or Back, the next arrow starts from the marker.
    // Keys move the focus there; a pointer just lets the old focus go.
    function focusFollow(id) {
        const ae = document.activeElement;
        if (!ae || !ae.dataset || !ae.dataset.id || !stage.contains(ae) || ae.dataset.id === id) return;
        if (input === "key" && (id === "hub" || (state.cur && state.cur.n[id] && state.cur.n[id].show > 0.5) || state.tw)) focusNode(id);
        else ae.blur();
    }

    /* ---------------- ambient traffic: one packet per road, always heading for the portrait ---------------- */
    const pktBox = $("#pkts");
    let pktAnims = [],
        pktRate = state.secret ? 2 : 1;
    function clearPackets() {
        pktAnims.forEach((a) => {
            try {
                a.cancel();
            } catch (e) {
                /* gone */
            }
        });
        pktAnims = [];
        pktBox.textContent = "";
    }
    function packets() {
        clearPackets();
        const c = state.cur;
        if (calm() || c.proj !== "map" || !onMap()) return;
        IDS.forEach((id, i) => {
            const n = c.n[id];
            if (n.show < 0.9 || closedKind(id)) return;
            const pts = n.pts.slice().reverse();
            let total = 0;
            const cum = [0];
            for (let k = 1; k < 4; k++) {
                total += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
                cum.push(total);
            }
            if (total < 40) return;
            const el = document.createElement("i");
            pktBox.append(el);
            if (!el.animate) return;
            const run = 0.5,
                kf = pts.map((p, k) => ({
                    transform: `translate(${p[0]}px,${p[1]}px)`,
                    opacity: k === 3 ? 0 : 0.9,
                    offset: (cum[k] / total) * run,
                }));
            kf[0].opacity = 0;
            kf.splice(1, 0, { transform: kf[0].transform, opacity: 0.9, offset: Math.min(0.01, kf[1].offset) });
            kf.push({ transform: kf[kf.length - 1].transform, opacity: 0, offset: 1 });
            for (let k = 1; k < kf.length; k++) if (kf[k].offset < kf[k - 1].offset) kf[k].offset = kf[k - 1].offset;
            const a = el.animate(kf, {
                duration: ((total / 55) * 1000) / run,
                iterations: Infinity,
                delay: -((i * 1370) % 5000),
                easing: "linear",
            });
            a.playbackRate = pktRate;
            pktAnims.push(a);
        });
    }

    /* ---------------- fog of war: hard-edged tiles on one small canvas ---------------- */
    // Pointing at a slab peeks through it. Pressing and holding scans it: the hatch breaks away in 8px chunks from the
    // hotspot outward, and letting go early lets it grow back. A plain click is a knock on a locked door.
    const FOG = { g: {}, box: null, ctx: null, probe: null, acc: 0, busy: false, seed: 1, phase: 0 };
    const COL = { bg: "#07060b", hatch: "#5d4f94", dimh: "#3a315e", dim: "#9280c8", text: "#c9b8f5", bright: "#efe8ff" };
    const SCAN = {};
    FOGIDS.forEach((id) => {
        SCAN[id] = scanned.has(id) ? 1 : 0;
    });
    // One place decides what a slab is. Unscanned: deny cursor, the quote is a bar wherever it would be printed (map slab, log,
    // projects list). Scanned: ordinary acquisition, a visible scanned state, the quote in place. `fresh` decodes that slab's quote in.
    function syncSlabs(fresh) {
        app.classList.toggle("teach", !scanned.size); // until the first scan lands, the first slab says how
        LOCKIDS.forEach((id) => {
            els[id].dataset.cur = "deny";
            $$(`#pane [data-slab="${id}"]`).forEach((r) => {
                r.dataset.cur = "deny";
            });
        });
        FOGIDS.forEach((id) => {
            const done = scanned.has(id),
                n = NODES[id];
            els[id].classList.toggle("scanned", done);
            if (done) delete els[id].dataset.cur;
            else els[id].dataset.cur = "deny";
            els[id].setAttribute("aria-label", `${n.label} ${n.chip} ${n.note}${done && n.quote ? " " + n.quote : ""}`);
            $$(`#pane [data-slab="${id}"]`).forEach((r) => {
                r.dataset.cur = done ? "link" : "deny";
            });
            $$(`.redact[data-q="${id}"]`).forEach((el) => {
                const show = done,
                    was = !el.classList.contains("bar");
                if (show === was && !(fresh === id)) return;
                el.classList.toggle("bar", !show);
                if (!show) {
                    el._dec = 0;
                    el.textContent = "";
                    el.setAttribute("role", "img");
                    el.setAttribute("aria-label", "[REDACTED]");
                    return;
                }
                el.removeAttribute("role");
                el.removeAttribute("aria-label");
                if (fresh === id && el.offsetParent) decode(el, n.quote, 620);
                else {
                    el._dec = 0;
                    el.textContent = n.quote;
                }
            });
        });
        placeCue();
    }
    // the hold costs what is behind the slab: 1.5s for a line and a quote, well under half that where there is only the line
    // (a finger holds for 1.1s: it covers what it scans, and a long press is already asking a lot of a thumb)
    const HOLD = { id: null, via: "", ms: 0, last: { id: null, p: 0, done: false } },
        holdMs = (id) => (NODES[id].quote ? 1500 : 650),
        HOLD_TOUCH_MS = 1100;
    function fogLayout() {
        FOG.n = state.cur.n; // nav: whose notes the canvas is laid out for (see lateJob)
        const c = state.cur,
            list = FOGIDS.map((id) => ({ id, r: c.n[id].note, show: c.n[id].show })).filter((o) => o.r && o.show > 0.5 && o.r.w > 20);
        if (!list.length) {
            fogCv.style.display = "none";
            FOG.box = null;
            FOG.g = {};
            return;
        }
        fogCv.style.display = "";
        const x0 = Math.min(...list.map((o) => o.r.x)) - 2,
            y0 = Math.min(...list.map((o) => o.r.y)) - 2;
        const w = R(Math.max(...list.map((o) => o.r.x + o.r.w)) + 2 - x0),
            h = R(Math.max(...list.map((o) => o.r.y + o.r.h)) + 2 - y0);
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (fogCv.width !== w * dpr || fogCv.height !== h * dpr) {
            fogCv.width = w * dpr;
            fogCv.height = h * dpr;
            fogCv.style.width = w + "px";
            fogCv.style.height = h + "px";
        }
        fogCv.style.transform = `translate(${R(x0)}px,${R(y0)}px)`;
        FOG.box = { x: R(x0), y: R(y0), w, h, dpr };
        FOG.ctx = fogCv.getContext("2d");
        const keep = {};
        list.forEach(({ id, r }) => {
            const cols = Math.ceil(r.w / T),
                rows = Math.ceil(r.h / T),
                old = FOG.g[id];
            const g =
                old && old.cols === cols && old.rows === rows && old.px === r.x && old.py === r.y
                    ? old
                    : { cols, rows, lvl: new Uint8Array(cols * rows).fill(scanned.has(id) ? 0 : 3), flash: 0 };
            g.px = r.x;
            g.py = r.y;
            g.x = r.x - FOG.box.x;
            g.y = r.y - FOG.box.y;
            g.w = r.w;
            g.h = r.h;
            keep[id] = g;
        });
        FOG.g = keep;
        fogDraw();
        kickFog();
    }
    // pointer position in the fog's own (world) coordinates, whatever the camera is doing
    function fogPoint(x, y) {
        const b = FOG.box;
        if (!b) return null;
        const r = fogCv.getBoundingClientRect();
        if (!r.width) return null;
        return { x: b.x + ((x - r.left) * b.w) / r.width, y: b.y + ((y - r.top) * b.h) / r.height };
    }
    function scanBusy() {
        return !!HOLD.id || FOGIDS.some((id) => !scanned.has(id) && SCAN[id] > 0);
    }
    function kickFog() {
        FOG.busy = true;
        if (calm() && !scanBusy()) {
            fogStep();
            fogDraw();
            return;
        }
        addJob(fogJob);
    }
    function fogStep() {
        let busy = false;
        const p = FOG.probe,
            still = calm(),
            U = state.cur.u || 1;
        FOGIDS.forEach((id, k) => {
            const g = FOG.g[id];
            if (!g) return;
            if (g.flash > 0) {
                g.flash--;
                busy = true;
            }
            const done = scanned.has(id),
                sc = SCAN[id],
                mine = p && p.id === id,
                spot = mine && !p.all;
            const hx = spot ? p.x - g.px : g.w / 2,
                hy = spot ? p.y - g.py : g.h / 2;
            const reach = sc * (Math.hypot(Math.max(hx, g.w - hx), Math.max(hy, g.h - hy)) + 16);
            for (let r = 0; r < g.rows; r++)
                for (let c = 0; c < g.cols; c++) {
                    const i = r * g.cols + c;
                    let tgt = 3,
                        hard = false;
                    if (done) {
                        tgt = 0;
                        hard = true;
                    } else {
                        if (mine && !p.touch) {
                            if (p.all) tgt = 2;
                            else {
                                const dx = c * T + 2 - hx,
                                    dy = (r * T + 2 - hy) * 1.2,
                                    d = Math.sqrt(dx * dx + dy * dy) / U;
                                tgt = d < 18 ? 0 : d < 28 ? 1 : d < 38 ? 2 : 3;
                            }
                        }
                        if (sc > 0 && !still) {
                            // whole 8px chunks let go at once, with a ragged front (reduced motion: the slab opens in one cut at the end)
                            const qx = c >> 1,
                                qy = r >> 1,
                                jit = ((qx * 7 + qy * 13 + k * 5) % 5) * 3;
                            if (Math.hypot(qx * 8 + 4 - hx, qy * 8 + 4 - hy) + jit < reach) {
                                tgt = 0;
                                hard = true;
                            }
                        }
                    }
                    const l = g.lvl[i];
                    if (l === tgt) continue;
                    busy = true;
                    if (still || hard) g.lvl[i] = tgt;
                    else if (l < tgt) {
                        if (Math.random() < 0.34) g.lvl[i] = l + 1;
                    } else if (Math.random() < 0.75) g.lvl[i] = l - 1;
                }
        });
        return busy;
    }
    function fogDraw() {
        const b = FOG.box,
            x = FOG.ctx;
        if (!b || !x) return;
        x.setTransform(b.dpr, 0, 0, b.dpr, 0, 0);
        x.clearRect(0, 0, b.w, b.h);
        FOGIDS.forEach((id, k) => {
            const g = FOG.g[id];
            if (!g) return;
            const hot = g.flash > 4 || g.flash === 2 || g.flash === 1,
                done = scanned.has(id);
            if (hot && done) {
                x.fillStyle = COL.text;
                x.fillRect(g.x, g.y, g.cols * T, g.rows * T);
            }
            for (let r = 0; r < g.rows; r++)
                for (let c = 0; c < g.cols; c++) {
                    const i = r * g.cols + c,
                        l = g.lvl[i];
                    if (!l) continue;
                    const tx = g.x + c * T,
                        ty = g.y + r * T;
                    if (l >= 2) {
                        x.fillStyle = hot ? COL.text : COL.bg;
                        x.fillRect(tx, ty, T, T);
                    }
                    x.fillStyle = hot ? COL.bg : l === 3 ? COL.hatch : COL.dimh;
                    if (l === 3) {
                        x.fillRect(tx, ty + 3, 1, 1);
                        x.fillRect(tx + 1, ty + 2, 1, 1);
                        x.fillRect(tx + 2, ty + 1, 1, 1);
                        x.fillRect(tx + 3, ty, 1, 1);
                    } else if (l === 2) {
                        x.fillRect(tx, ty + 3, 1, 1);
                        x.fillRect(tx + 2, ty + 1, 1, 1);
                    } else x.fillRect(tx + 1, ty + 2, 1, 1);
                    if (l === 3 && !hot && ((i * 2654435761 + (FOG.seed + k) * 40503) >>> 0) % 29 === 0) {
                        x.fillStyle = COL.dim;
                        x.fillRect(tx + 1, ty + 1, 2, 2);
                    }
                }
            // dashed outline: marches while probed, goes solid once scanned
            x.fillStyle = done ? COL.text : COL.dim;
            const W2 = g.cols * T,
                H2 = g.rows * T,
                ph = FOG.probe && FOG.probe.id === id ? FOG.phase : 0;
            for (let i = 0; i < W2; i++)
                if (done || ((i + ph) >> 2) % 2 === 0) {
                    x.fillRect(g.x + i, g.y - 1, 1, 1);
                    x.fillRect(g.x + W2 - 1 - i, g.y + H2, 1, 1);
                }
            for (let i = 0; i < H2; i++)
                if (done || ((i + ph) >> 2) % 2 === 0) {
                    x.fillRect(g.x + W2, g.y + i, 1, 1);
                    x.fillRect(g.x - 1, g.y + H2 - 1 - i, 1, 1);
                }
            const pr = calm() ? Math.floor(SCAN[id] * 4) / 4 : SCAN[id]; // reduced motion: the bar fills in four cuts
            if (SCAN[id] > 0 && !done) {
                x.fillStyle = COL.bg;
                x.fillRect(g.x, g.y + H2 - 4, W2, 4);
                x.fillStyle = COL.bright;
                x.fillRect(g.x, g.y + H2 - 3, Math.round((W2 * pr) / 8) * 8, 3);
            }
        });
    }
    // perf: the 420ms re-roll of the static only moves its specks, so only the tiles whose speck comes or goes are painted again
    // (about one in fifteen) instead of clearing and repainting every tile of every slab. `was` is the seed the canvas was last
    // painted with. A hatch tile is repainted exactly as fogDraw paints it (ground, four hatch dots, the speck), and tiles do
    // not overlap, so the canvas ends up as fogDraw would leave it. Wherever that could not be guaranteed pixel for pixel (a
    // scale or an offset that is not whole device pixels, a slab mid-flash, two slabs touching) it is the full repaint.
    function fogTwinkle(was) {
        const b = FOG.box,
            x = FOG.ctx;
        if (!b || !x) return;
        const gs = FOGIDS.map((id) => FOG.g[id] || null),
            whole = (v) => v === Math.floor(v);
        let ok = whole(b.dpr);
        gs.forEach((g, k) => {
            if (!g || !ok) return;
            if (g.flash > 0 || !whole(g.x * b.dpr) || !whole(g.y * b.dpr)) {
                ok = false;
                return;
            }
            for (let j = 0; j < k; j++) {
                const o = gs[j];
                if (
                    o &&
                    g.x - 1 < o.x + o.cols * T + 1 &&
                    o.x - 1 < g.x + g.cols * T + 1 &&
                    g.y - 1 < o.y + o.rows * T + 1 &&
                    o.y - 1 < g.y + g.rows * T + 1
                )
                    ok = false;
            }
        });
        if (!ok) {
            fogDraw();
            return;
        }
        x.setTransform(b.dpr, 0, 0, b.dpr, 0, 0);
        gs.forEach((g, k) => {
            if (!g) return;
            for (let i = 0; i < g.lvl.length; i++) {
                if (g.lvl[i] !== 3) continue;
                const now = ((i * 2654435761 + (FOG.seed + k) * 40503) >>> 0) % 29 === 0,
                    before = ((i * 2654435761 + (was + k) * 40503) >>> 0) % 29 === 0;
                if (now === before) continue;
                const tx = g.x + (i % g.cols) * T,
                    ty = g.y + Math.floor(i / g.cols) * T;
                x.fillStyle = COL.bg;
                x.fillRect(tx, ty, T, T);
                x.fillStyle = COL.hatch;
                x.fillRect(tx, ty + 3, 1, 1);
                x.fillRect(tx + 1, ty + 2, 1, 1);
                x.fillRect(tx + 2, ty + 1, 1, 1);
                x.fillRect(tx + 3, ty, 1, 1);
                if (now) {
                    x.fillStyle = COL.dim;
                    x.fillRect(tx + 1, ty + 1, 2, 2);
                }
            }
        });
    }
    function holdUI(p) {
        if (HOLD.via === "touch") {
            if (p >= 0.08 || SG.id) {
                gaugeShow(HOLD.id, p);
                tagEl.classList.add("off");
            }
            return;
        } // a finger gets the plate on its stem; under 8% it may still be a tap
        curEl.style.setProperty("--p", p.toFixed(3)); // the active skin draws its own gauge from this
        if (C.tgt && fogIdOf(C.tgt) === HOLD.id) setTag("scan " + String(Math.floor(p * 100)).padStart(2, "0") + "%");
    }
    function fogJob(now, dt) {
        let scanning = false;
        for (const id of FOGIDS) {
            if (scanned.has(id)) continue;
            const before = SCAN[id];
            if (HOLD.id === id) {
                const v = (SCAN[id] = Math.min(1, Math.max(before, (clock() - HOLD.started) / HOLD.ms)));
                scanning = true;
                if (Math.floor(v * 10) !== Math.floor(before * 10)) {
                    SFX.play("scan", v);
                    if (HOLD.via === "ptr" && C.in) burst(C.x, C.y, 3);
                }
                holdUI(v);
                if (v >= 1) {
                    scanDone(id);
                    holdRelease();
                }
            } else if (before > 0) {
                SCAN[id] = Math.max(0, before - dt / 420);
                scanning = true; // let go early: the fog grows back, all of it
                if (SG.id === id) {
                    if (SCAN[id] > 0) gaugeShow(id, SCAN[id], "drain");
                    else gaugeOff();
                }
                if (!SCAN[id] && FOG.probe && FOG.probe.touch && FOG.probe.id === id) FOG.probe = null;
            }
        }
        FOG.acc += dt;
        let stepped = 0;
        while (FOG.acc >= 45 && stepped < 3) {
            FOG.acc -= 45;
            stepped++;
            FOG.busy = fogStep();
            FOG.phase++;
        }
        if (stepped || scanning) fogDraw();
        return FOG.busy || scanning || scanBusy();
    }
    const fogIdOf = (el) => {
        const id = el && el.dataset ? el.dataset.id || el.dataset.node : null;
        return id && NODES[id] && NODES[id].kind === "fog" ? id : null;
    };
    // a locked door (no fog, nothing to scan): on the map, or as its row in the listing
    const lockIdOf = (el) => {
        const id = el && el.dataset ? el.dataset.id || el.dataset.node : null;
        return id && NODES[id] && NODES[id].kind === "lock" && (el.classList.contains("node") || el.dataset.slab) ? id : null;
    };
    // shut: a knock on it is refused. A fog slab until it is scanned; a locked door always. Nothing is shut where there is no map.
    const shut = (id) => closedKind(id) && !scanned.has(id);
    function holdStart(id, via, probe, ms) {
        HOLD.last = { id: null, p: 0, done: false };
        if (!FOGIDS.includes(id) || scanned.has(id)) return false;
        HOLD.id = id;
        HOLD.via = via;
        HOLD.ms = ms || holdMs(id);
        // Use elapsed time, even if frames are dropped during a long press.
        HOLD.started = clock() - SCAN[id] * HOLD.ms;
        clearTimeout(HOLD.timer);
        HOLD.timer = later(() => {
            if (HOLD.id === id && !scanned.has(id)) {
                scanDone(id);
                holdRelease();
            }
        }, Math.max(0, HOLD.ms * (1-SCAN[id])));
        if (probe) FOG.probe = probe;
        app.classList.add("holding");
        // a hold from the keyboard has no pointer under it: the glyph is parked on the slab for as long as the key is down, so the
        // active skin draws its gauge where the scan is. It goes back to the pointer (or away) when the key comes up.
        HOLD.at = null;
        if (via === "key") {
            const nt = els[id] ? $(".note", els[id]) : null,
                r = nt ? nt.getBoundingClientRect() : null;
            if (r && r.width) HOLD.at = [R(r.left + r.width / 2), R(r.top + r.height / 2)];
        }
        curEl.classList.add("holding");
        holdUI(SCAN[id]);
        kickFog();
        setCurState();
        addJob(cursorJob);
        return true;
    }
    function holdRelease() {
        const id = HOLD.id;
        if (!id) return HOLD.last;
        clearTimeout(HOLD.timer);
        HOLD.last = { id, p: SCAN[id], done: scanned.has(id) };
        HOLD.id = null;
        HOLD.at = null;
        curEl.classList.remove("holding");
        curEl.style.setProperty("--p", "0");
        setCurState();
        addJob(cursorJob);
        app.classList.remove("holding");
        if (SG.id === id && !scanned.has(id) && SCAN[id] < 0.08) gaugeOff();
        if (C.tgt && fogIdOf(C.tgt) === id && tagEl.textContent.startsWith("scan")) setTag(tagFor(C.tgt));
        kickFog();
        return HOLD.last;
    }
    // a press that was a scan, or the start of one, is not also a knock on the door
    const wasHold = (id) => HOLD.last.id === id && (HOLD.last.done || HOLD.last.p >= 0.22);
    let denyT = 0;
    const calloutEl = $("#callout");
    let coT = 0;
    function hideCallout() {
        clearTimeout(coT);
        stage.classList.remove("co-motd");
        if (calloutEl.hidden) return;
        calloutEl.hidden = true;
        C.boxDirty = true;
        addJob(cursorJob);
    }
    function setProbe(p) {
        const was = FOG.probe;
        FOG.probe = p;
        if (p && (!was || was.id !== p.id)) {
            if (scanned.has(p.id)) showCallout(p.id);
            else hideCallout();
        }
        if (!p && was) hideCallout(); // the sheet is only there while its slab is pointed at or focused
        if (p || was) kickFog();
    }
    // The result sheet is the slab's own card opened out to the whole line: it unfolds over its own label row and its own slab
    // (its header restates the label it covers), so the next slab and its label stay in the clear. Where its own band is too
    // short (small world units, the rail's 24px rows) it takes whichever nearby place covers the least, and an unscanned
    // neighbour, the thing you would reach for next, counts four times over.
    function showCallout(id, again) {
        const n = NODES[id],
            c = state.cur,
            p = c.n[id],
            r = p && p.note;
        if (!r || !n.quote || p.show < 0.5 || !FOG.box || state.tw || narrow()) {
            calloutEl.hidden = true;
            stage.classList.remove("co-motd");
            return;
        }
        const fresh = again || calloutEl.hidden || calloutEl.dataset.id !== id;
        calloutEl.dataset.id = id;
        $("#c-h").textContent = `${n.path} · ${n.chip}`;
        $("#c-s").textContent = " - ";
        if (fresh) {
            decode($("#c-t"), n.note, 160);
            decode($("#c-q"), n.quote, 520);
        }
        // it has to land inside what the camera is showing right now, so its limits are the stage edges seen through the camera
        const map = c.proj === "map",
            k = map ? CAM.k : 1,
            U = Math.max(1, c.u || 1),
            vx1 = map ? (c.W - 8 - CAM.x) / k : 392,
            vy0 = map ? (4 - CAM.y) / k : 4,
            vy1 = map ? (c.H - 6 - CAM.y) / k : c.h - 3;
        const lbl = $(".lbl", els[id]),
            top0 = R(p.y + (lbl ? lbl.offsetTop : -11)) - 1;
        // it starts at the slab's own label and runs to the stage edge; where that is under a comfortable line (a small
        // stage), it keeps its right edge and grows back over its own road instead of turning into a tall, narrow column
        const want = R(300 * U),
            l0 = R(p.x + (lbl ? lbl.offsetLeft : 14));
        let left = map && vx1 - l0 < 232 * U ? Math.max(R((8 - CAM.x) / k), Math.min(l0, R(vx1 - want))) : l0;
        // and it stops short of its own folder wherever that still leaves a readable line
        const par = c.n[n.parent] && n.parent !== "hub" ? rectOf(n.parent, c.n[n.parent], GEO[c.proj] || GEO.tree, c.u || 1) : null;
        if (map && par && left < par[2] + 6 && vx1 - (par[2] + 6) >= 264 * U) left = Math.min(l0, R(par[2] + 6));
        // nor does it ever lie across the marker: where the marker stands in its way (on the slab's own folder, on a small
        // stage), the sheet starts past it and wraps to more lines instead
        if (map && state.at !== "hub" && !player.classList.contains("dock")) {
            const mp = posOf(state.at, c),
                mr = GEO.map.mk * (c.u || 1) * 0.75 + 4;
            if (left < mp[0] + mr && l0 > mp[0] && mp[1] + mr > top0 && mp[1] - mr < r.y + r.h && vx1 - (mp[0] + mr + 6) >= 200 * U)
                left = Math.max(left, R(mp[0] + mr + 6));
        }
        calloutEl.style.minHeight = "";
        calloutEl.hidden = false;
        calloutEl.classList.remove("tight", "nohead", "bare");
        // three settings of the same card, tried in order: as it is, set closer, and set closer without the header line.
        // Each is measured at the full text, whatever the decode is showing right now.
        // The rail has a fourth: the quote alone (its [REDACTED] is already on the row's own chip).
        const FORMS = [[], ["tight"], ["tight", "nohead"]];
        if (!map) FORMS.push(["tight", "nohead", "bare"]);
        const measure = (wd) => {
            const q = $("#c-q"),
                t = $("#c-t"),
                qn = q.textContent,
                tn = t.textContent;
            q.textContent = n.quote;
            t.textContent = n.note;
            calloutEl.style.width = wd + "px";
            const out = FORMS.map((f) => {
                calloutEl.classList.remove("tight", "nohead", "bare");
                f.forEach((x) => calloutEl.classList.add(x));
                return calloutEl.offsetHeight;
            });
            calloutEl.classList.remove("tight", "nohead", "bare");
            q.textContent = qn;
            t.textContent = tn;
            return out;
        };
        let w = 0,
            hs = null;
        const G = GEO[c.proj] || GEO.tree,
            u = c.u || 1,
            own = rectOf(id, p, G, u),
            obs = [];
        // in the rail every row is a way to somewhere: the sheet goes under the tree before it lies on one of them
        IDS.forEach((o) => {
            if (o === id || !c.n[o] || c.n[o].show < 0.5) return;
            const q2 = rectOf(o, c.n[o], G, u);
            obs.push([q2, (FOGIDS.includes(o) && !scanned.has(o) ? 4 : o === n.parent ? 0.4 : 1) * (map ? 1 : 8)]);
        }); // its own folder is where it hangs from: touching that is the cheapest touch
        const sib = KIDS[n.parent].filter((o) => c.n[o] && c.n[o].show > 0.5).map((o) => rectOf(o, c.n[o], G, u));
        const treeEnd = map ? 0 : Math.max(...obs.map((o) => o[0][3]), own[3]);
        if (!map) {
            if (!c.nostatus) obs.push([[40, c.statusY, 350, c.statusY + 108], 0.25]);
            obs.push([[40, c.motdY, 392, c.motdY + 22], 0.1]);
        } // the status rows and the motd are only read: they give way first
        // wherever it sits over its own slab, it covers that slab to its bottom edge: no strip of it shows under the sheet
        const hAt = (y, h) => (y <= r.y ? Math.max(h, R(r.y + r.h + 2 - y)) : h);
        const place = (h) => {
            const cands = [top0, Math.max(...sib.map((q2) => q2[3])) + 4, Math.min(...sib.map((q2) => q2[1])) - h - 4];
            if (!map) cands.push(treeEnd + 6, vy1 - h);
            for (let dy = 2; dy <= 40 * u; dy += 2) cands.push(top0 - dy); // up only: moved down, its own label would show over its top edge
            let top = top0,
                bs = 1e12;
            cands.forEach((y) => {
                const hh = hAt(y, h);
                let sc = Math.abs(y - top0) * 3 + (y < vy0 || y + hh > vy1 ? 1e6 : 0); // it belongs on its slab: far away has to be much emptier to win
                for (const [q2, wt] of obs) {
                    const ox = Math.min(left + w, q2[2]) - Math.max(left, q2[0]),
                        oy = Math.min(y + hh, q2[3] + 2) - Math.max(y, q2[1] - 2);
                    if (ox > 0 && oy > 0) sc += ox * oy * wt;
                }
                if (sc < bs) {
                    bs = sc;
                    top = y;
                }
            });
            return [top, bs];
        };
        if (map)
            (c.hud || []).forEach((hr) =>
                obs.push([[(hr[0] - CAM.x) / k, (hr[1] - CAM.y) / k, (hr[2] - CAM.x) / k, (hr[3] - CAM.y) / k], 6]),
            ); // never across a plate
        const fitAt = (L, full) => {
            left = L;
            w = full ? vx1 - left : Math.max(160, Math.min(Math.max(r.x + r.w + 1 - left, want), vx1 - left));
            hs = measure(w);
            let b2 = null;
            for (let i = 0; i < FORMS.length; i++) {
                const [t2, c2] = place(hs[i]);
                if (!b2 || c2 < b2[1] * 0.7) b2 = [t2, c2, i];
                if (b2[1] <= 40) break;
            } // no clean place at full size: try it set closer
            return { left, w, top: b2[0], cost: b2[1], form: b2[2], h: hAt(b2[0], hs[b2[2]]) };
        };
        let best = fitAt(left);
        // a rail with no clean place for it at its label's indent: the same card from the rail's own margin, where the wider
        // line makes it a line shorter. It is kept only if it lands on clearly less.
        if (!map && best.cost > 40 && left > 40) {
            const wide = fitAt(40, true);
            if (wide.cost < best.cost * 0.85) best = wide;
        }
        left = best.left;
        w = best.w;
        const top = best.top,
            h = best.h;
        FORMS[best.form].forEach((x) => calloutEl.classList.add(x));
        calloutEl.style.width = w + "px";
        calloutEl.style.minHeight = h + "px";
        calloutEl.style.left = left + "px";
        calloutEl.style.top = R(top) + "px";
        // the motd is only read: where the sheet has to lie on it, it steps out until the sheet is put away
        stage.classList.toggle("co-motd", !map && top + h > c.motdY - 2 && top < c.motdY + 24);
        if (fresh && !calm()) restart(calloutEl, "in");
        C.boxDirty = true;
        addJob(cursorJob); // the lock frames the open sheet
        // a pointer puts the sheet away by leaving; a finger has already left. Its sheet stays for a read, then gives the node
        // back: the slab under it now carries the line, and a tap on it opens the sheet again.
        clearTimeout(coT);
        if (LAST.touch)
            coT = later(() => {
                if (!LAST.touch || calloutEl.hidden) return;
                if (FOG.probe && !FOG.probe.key && !HOLD.id) {
                    FOG.probe = null;
                    kickFog();
                }
                hideCallout();
            }, 5200);
        if (again && c.pan) camFollow([left, Math.min(top, own[1]), left + w, Math.max(top + h, own[3])], true); // on a panning stage, asked for by a scan, a click or a key: bring it on screen
    }
    function scanDone(id, fromShell = false) {
        if (scanned.has(id)) return;
        const held =
            (!!FOG.probe && FOG.probe.id === id && !!FOG.probe.all && !FOG.probe.key) ||
            (!!document.activeElement && !!document.activeElement.dataset && document.activeElement.dataset.slab === id); // held on its row in the pane
        scanned.add(id);
        SCAN[id] = 1;
        if (!TOUR.on) store.set("bz-scan", Array.from(scanned).join(",")); // the tour's scan is the tour's, not the visitor's
        syncSlabs(id); // the bars in the pane decode in place, the slab stops denying
        const g = FOG.g[id];
        if (g) g.flash = 6;
        SFX.play("scanok");
        showScanCount(true);
        bezel(els[id]);
        pendSync();
        // where the answer is read: on the desk the slab's sheet opens; in the split frames the pane goes to its row and the line decodes there
        if (!fromShell) {
            if (narrow()) reveal(id, true, held);
            else showCallout(id, true);
        }
        if (C.in && HOLD.via === "ptr") burst(C.x, C.y, 12);
        if (HOLD.via === "touch") {
            gaugeShow(id, 1, "done");
            clearTimeout(SG.t);
            SG.t = later(gaugeOff, 900);
            burst(TP.x, TP.y, 12);
            if (TA.el) {
                brkEl.classList.remove("deny");
                touchTag("", false);
            }
        }
        if (!calm()) {
            restart(root, "kick");
            later(() => root.classList.remove("kick"), 260);
        }
        if (C.tgt && fogIdOf(C.tgt) === id) {
            setTag("");
            C.kind = "link";
            setCurState();
        }
        roads[id].classList.add("seen"); // the road to it is an open road now
        announce(`${NODES[id].path} ${NODES[id].note}${NODES[id].quote ? " " + NODES[id].quote : ""}`);
        // the secret belongs on the map: scanned where no map is showing, it waits until the map is back (see arrive)
        if (scanned.size === FOGIDS.length && !state.secret && !TOUR.on && (onMap() || calm())) later(secret, 1100);
    }
    // In the split frames the result of a scan is read where it is printed: in the slab's row. The pane scrolls to the row and
    // the line decodes in place. Nothing opens over the page and there is nothing to close. Held on the row itself, the row
    // only moves if it must.
    function rowOf(id) {
        const sec = $(`#pane > [data-view="${state.view}"]`);
        return (
            (sec &&
                $$(`[data-slab="${id}"], .row[data-node="${id}"]`, sec).find(
                    (r) => r.offsetParent && (r.dataset.slab || $(".redact", r)),
                )) ||
            null
        );
    }
    function paneTo(row, centre) {
        const pr = pane.getBoundingClientRect(),
            rr = row.getBoundingClientRect(),
            foot = app.dataset.map === "full" ? 10 : 34; // with the map folded the answer line may sit over the last of the pane
        let top = pane.scrollTop;
        if (centre) top += rr.top - pr.top - Math.max(12, (pr.height - foot - rr.height) / 2);
        else if (rr.top < pr.top + 8) top += rr.top - pr.top - 12;
        else if (rr.bottom > pr.bottom - foot) top += rr.bottom - (pr.bottom - foot);
        top = clamp(R(top), 0, Math.max(0, pane.scrollHeight - pane.clientHeight));
        if (Math.abs(top - pane.scrollTop) > 1) {
            DUCK.prog = clock();
            pane.scrollTo({ top, behavior: calm() ? "auto" : "smooth" });
        }
    }
    function reveal(id, fresh, held) {
        const n = NODES[id],
            show = (again) => {
                const row = rowOf(id);
                if (!row) return;
                paneTo(row, !held);
                row.classList.add("lit");
                clearTimeout(row._lit);
                row._lit = later(() => row.classList.remove("lit"), 1800);
                const q = $(`.redact[data-q="${id}"]`, row);
                if (q && n.quote && again) decode(q, n.quote, fresh ? 620 : 320);
            };
        if (app.classList.contains("term-open") && !KB.on) closeTerm(); // the drawer is over the pane: it steps aside
        if (rowOf(id)) {
            show(!fresh);
            return;
        } // a fresh scan is already decoding there (syncSlabs)
        state.want = null;
        travel("projects");
        later(() => show(true), calm() ? 0 : 480); // this page has no line for it: go where it is listed
    }
    function showScanCount(flash) {
        const dd = $("#r-scan"),
            was = dd.classList.contains("full"),
            txt = `${scanned.size}/${FOGIDS.length}`;
        if (dd.textContent !== txt) {
            dd.textContent = txt;
            if (flash && !calm()) restart(dd, "flash");
        }
        stampFull(dd, scanned.size === FOGIDS.length, was || !flash);
    }
    // One rule for a slab, from anywhere on the map, by pointer or by key: a quick tap on an unscanned slab is a knock
    // (permission denied: jolt, tag, console echo) and never moves the marker; a hold scans; a scanned slab re-opens its sheet.
    function deny(id, typed) {
        state.denyFlag = !typed;
        SFX.play("deny");
        const g = FOG.g[id];
        if (FOGIDS.includes(id)) SCAN[id] = 0;
        if (g) {
            g.flash = 8;
            g.lvl.fill(3);
            kickFog();
        }
        if (TA.el && (fogIdOf(TA.el) === id || lockIdOf(TA.el) === id)) {
            brkEl.classList.add("deny");
            touchTag("permission denied", true);
        }
        if (C.tgt && (fogIdOf(C.tgt) === id || lockIdOf(C.tgt) === id)) {
            setTag("permission denied");
            clearTimeout(denyT);
            denyT = later(() => {
                if (C.tgt && (fogIdOf(C.tgt) === id || lockIdOf(C.tgt) === id) && !HOLD.id) setTag(tagFor(C.tgt));
            }, 1100);
        }
        if (!calm()) {
            restart(els[id], "denied");
            $$(`#pane [data-slab="${id}"]`).forEach((r) => restart(r, "denied"));
            restart(brkEl, "snap");
        }
        jolt();
        announce(`permission denied: ${NODES[id].path}`); // what the tag says is what is spoken
        if (!typed) echo("cd " + id, [`hold to reveal, or type scan ${id}`], VIEWS[state.view].path); // typed: the console already said it
    }
    function slabTap(id) {
        if (shut(id)) {
            deny(id);
            return;
        }
        if (narrow()) {
            reveal(
                id,
                false,
                !!(document.activeElement && document.activeElement.dataset && document.activeElement.dataset.slab === id) ||
                    (!!TA.el && TA.el.dataset.slab === id),
            );
            return;
        }
        if (!FOG.probe || FOG.probe.id !== id) setProbe({ id, all: true, key: input === "key" });
        showCallout(id, true);
        if (input === "key") bezel(els[id]); // a pointer click is answered by the click handler
    }
    function secret() {
        if (state.secret) return;
        state.secret = true;
        store.set("bz-secret", "1");
        markCleared();
        SFX.play("secret");
        announce("What did the average hide?");
        echo("cat /etc/motd", ["What did the average hide?"], VIEWS[state.view].path);
        pktRate = 2;
        if (calm()) return;
        app.classList.add("allroads");
        restart(monitor, "surge");
        pktAnims.forEach((a) => {
            a.playbackRate = 6;
        });
        // every road but one: the door that takes no scan stays shut, and answers with the knock it always gives
        later(() => {
            if (!app.classList.contains("allroads") || state.tw) return;
            LOCKIDS.forEach((id) => {
                if (state.cur.n[id] && state.cur.n[id].show > 0.5) {
                    restart(els[id], "denied");
                    $$(`#pane [data-slab="${id}"]`).forEach((r) => restart(r, "denied"));
                }
            });
        }, 1500);
        later(() => {
            app.classList.remove("allroads");
            monitor.classList.remove("surge");
            pktAnims.forEach((a) => {
                a.playbackRate = pktRate;
            });
        }, 2800);
    }
    // what stays after the secret: the line under the portrait is lit for good (the scanned roads are already open; the locked one stays shut)
    const markCleared = () => app.classList.toggle("cleared", state.secret);

    /* ---------------- text + number effects ---------------- */
    const GLY = "#/\\_<>=+*01[]";
    function decode(el, text, dur, mode, done) {
        if (calm() || !dur) {
            el._dec = 0;
            el.textContent = text;
            if (done) done();
            return;
        }
        const t0 = clock();
        el._dec = t0;
        addJob((now) => {
            if (el._dec !== t0) return false;
            const f = Math.min(1, (now - t0) / dur),
                k = Math.floor(f * text.length);
            if (f >= 1) {
                el._dec = 0;
                el.textContent = text;
                if (done) done();
                return false;
            }
            let s = text.slice(0, k);
            if (mode === "type") s += "\u2588";
            else for (let i = k; i < text.length; i++) s += text[i] === " " ? " " : GLY[(Math.random() * GLY.length) | 0];
            el.textContent = s;
            return true;
        });
    }
    const DIG = { cut: false }; // perf: set while the clock catches up after the tab was hidden (see tick)
    function setDigits(el, str) {
        // every digit lives in a clipped cell one line high, so the roll happens inside the glyph box and never above the line
        if (el.children.length !== str.length) {
            el.textContent = "";
            for (const ch of str) {
                const s = document.createElement("span");
                s.className = "tk";
                const g = document.createElement("b");
                g.textContent = ch;
                s.append(g);
                el.append(s);
            }
            return;
        }
        const still =
            calm() ||
            document.hidden ||
            DIG.cut ||
            app.dataset.mode === "read" ||
            !(el.checkVisibility ? el.checkVisibility() : el.getClientRects().length); // reading views swap digits, they do not roll them; a readout that is not rendered (split frames) does not roll either
        for (let i = 0; i < str.length; i++) {
            const g = el.children[i].firstChild;
            if (g.textContent === str[i]) continue;
            g.textContent = str[i];
            if (!still && g.animate)
                g.animate([{ transform: "translateY(-0.8em)" }, { transform: "none" }], { duration: 160 * SLOW, easing: "steps(4)" });
        }
    }
    function countTo(el, to, fmt) {
        const from = el._n === undefined ? to : el._n;
        el._n = to;
        if (calm() || from === to) {
            el.textContent = fmt(to);
            return;
        }
        const t0 = clock(),
            my = (el._c = t0),
            D = 60 * Math.abs(to - from);
        addJob((now) => {
            if (el._c !== my) return false;
            const f = Math.min(1, (now - t0) / D);
            el.textContent = fmt(R(lerp(from, to, f)));
            return f < 1;
        });
    }
    $$("[data-fx]").forEach((el) => {
        el.dataset.txt = el.textContent;
    });
    $$("#pane > [data-view]").forEach((sec) => {
        $$(".row, .marker, .foot, .thead-row, .blk, .head3", sec).forEach((el, i) => el.style.setProperty("--i", i));
    });
    let txT = 0;
    function paneTx() {
        if (calm()) return;
        restart(panewrap, "txon", pane, "enter");
        clearTimeout(txT);
        txT = later(() => {
            panewrap.classList.remove("txon");
            pane.classList.remove("enter");
        }, 620);
        const sec = $(`#pane > [data-view="${state.view}"]`);
        $$("[data-fx]", sec).forEach((el) =>
            el.dataset.fx === "type" ? decode(el, el.dataset.txt, 300, "type") : decode(el, el.dataset.txt, 420),
        );
    }

    /* ---------------- navigation: every route change is a walk ---------------- */
    const curtain = $("#curtain"),
        FOLD_A = 0.3;
    let foldT = 0,
        trailTok = 0;
    // the fold's cut: called once, in the dark, between power-down and redraw
    function foldSwap(tw) {
        if (tw.swapped) return;
        tw.swapped = true;
        const to = tw.to;
        app.dataset.proj = to.proj;
        applyStageVars(to);
        app.classList.remove("foldout");
        app.classList.add("foldin");
        const d = tw.from.edge - to.edge;
        if (d < 0) {
            curtain.style.width = -d + "px";
            curtain.style.display = "block";
            curtain.style.transform = "translateX(0px)";
        } else if (d > 0) panewrap.style.transform = `translateX(${d}px)`;
    }
    function tweenJob(now) {
        const tw = state.tw;
        if (!tw) return false;
        const t = Math.min(1, (now - tw.t0) / tw.D);
        if (!tw.warm && t >= 0.5 && !tw.walk) {
            tw.warm = true;
            if (t < 1) camFor(tw.to, state.view);
        } // nav: the push arrive() will ask for, found half way there (see camFor)
        if (!tw.same) {
            if (t >= FOLD_A) {
                const first = !tw.swapped;
                foldSwap(tw);
                const e = ease((t - FOLD_A) / (1 - FOLD_A)),
                    d = tw.from.edge - tw.to.edge;
                state.cur = mixHub(tw.from, tw.to, e, true);
                render(!first);
                if (first) {
                    fogLayout();
                    buildGauge();
                    C.boxDirty = true;
                    rehover();
                }
                if (d < 0) curtain.style.transform = `translateX(${R(-d * e)}px)`;
                else if (d > 0) panewrap.style.transform = `translateX(${R(d * (1 - e))}px)`;
            }
        } else {
            const rp = tw.rp,
                e = easeWalk(t),
                p = polyAt(rp.pts, e);
            setPlayer(p);
            drawTrail(p);
            while (tw.fired < rp.stops.length - 1 && e >= rp.stops[tw.fired].f) {
                const id = rp.stops[tw.fired].id;
                if (id === "hub") restart(monitor, "hit");
                else restart(els[id], "pass");
                SFX.play("step", tw.fired);
                tw.fired++;
            }
        }
        C.boxDirty = true;
        addJob(cursorJob);
        if (t < 1) return true;
        finishTween();
        return !!state.tw; // a held arrow (or a follow-up) may already have started the next leg
    }
    // snap = something else is taking over right now (another route, a resize): land without the follow-ups
    function finishTween(snap) {
        const tw = state.tw;
        if (!tw) return;
        state.tw = null;
        if (!tw.same) {
            foldSwap(tw);
            panewrap.style.transform = "";
            curtain.style.display = "none";
            clearTimeout(foldT);
            foldT = later(() => app.classList.remove("foldin"), 460);
        }
        state.cur = tw.to;
        render();
        app.classList.remove("tween", "fold", "foldout");
        player.classList.remove("go");
        arrive(tw.b, false, tw.walk);
        if (!tw.same) buildGauge();
        settleTrail();
        C.boxDirty = true;
        addJob(cursorJob);
        rehover();
        if (snap) return;
        if (tw.done) tw.done();
        if (tw.key && KEYS.held) navMove(KEYS.held); // the arrow is still down: keep walking
    }
    // when the marker stops, its trail catches up with it square by square
    function settleTrail() {
        const my = ++trailTok;
        let n = 0;
        if (calm() || !lastP || !trailPts.length) {
            clearTrail();
            return;
        }
        addJob(() => {
            if (my !== trailTok || state.tw) return false;
            drawTrail(lastP);
            if (++n < 38) return true;
            clearTrail();
            return false;
        });
    }
    function startTween(from, to, a, b, o) {
        o = o || {};
        const same = from === to,
            hops = hopsTo(a, b);
        const tw = {
            from,
            to,
            a,
            b,
            same,
            t0: clock(),
            D: !same ? 440 : o.key ? Math.min(420, 170 * Math.max(1, hops)) : Math.max(280, Math.min(460, 140 + 110 * hops)),
            fired: 0,
            rp: null,
            walk: !!o.walk,
            key: !!o.key,
            done: o.done,
            swapped: false,
        };
        trailTok++;
        app.classList.add("tween");
        zone.classList.toggle("off", !o.walk || zone.classList.contains("off"));
        player.classList.remove("dock");
        player.classList.add("go");
        clearPackets();
        if (same) {
            tw.rp = routePoly(a, b, to);
            lastP = null;
            setPlayer(tw.rp.pts[0]);
            if (!trailPts.length || !o.key) clearTrail();
        } else {
            // fold: power down where things stand; the cut and the redraw come at FOLD_A
            clearTimeout(foldT);
            app.classList.remove("foldin");
            app.classList.add("fold", "foldout");
            player.classList.add("hide");
            clearTrail();
            hideCallout();
            setCam({ k: 1, x: 0, y: 0 }, false);
        }
        state.tw = tw;
        addJob(tweenJob);
    }
    // walk the marker along the roads without changing the page
    function walkTo(id, o) {
        o = o || {};
        if (state.tw) finishTween(true);
        const c = state.cur;
        if (!NODES[id] || id === state.at || (id !== "hub" && (!c.n[id] || c.n[id].show < 0.5))) return false;
        if (calm()) {
            arrive(id, true, true);
            if (o.done) o.done();
            return true;
        }
        startTween(c, c, state.at, id, { walk: true, key: !!o.key, done: o.done });
        camFollow(nodeRect(id, c), true); // the camera sets off with the marker, so it is never walking off screen
        if (!o.key) packetsSoon();
        return true;
    }
    let pktT = 0;
    function packetsSoon() {
        clearTimeout(pktT);
        pktT = later(() => {
            if (!state.tw) packets();
        }, 700);
    }
    const parseView = () => viewForPath(currentURL()) || nameMissing();
    function syncPrompt(anim) {
        // in a narrow frame the line cannot always carry both: there the prompt is the path alone, whole, and never an ellipsis
        const path = VIEWS[state.view].path,
            full = `bolin@chi:${path}$`,
            txt = narrow() && full.length * 7.9 > consoleEl.clientWidth * 0.5 ? `${path}$` : full,
            el = $("#cprompt");
        if (anim && !calm() && el.textContent !== txt) decode(el, txt, 160);
        else {
            el._dec = 0;
            el.textContent = txt;
        }
    }
    function go(view) {
        const want = state.want;
        state.want = null;
        const wanted = (lay) =>
            want &&
            NODES[want] &&
            NODES[want].view === view &&
            !closedKind(want) &&
            (want === "hub" || (lay.n[want] && lay.n[want].show > 0.5))
                ? want
                : VIEWS[view].node;
        if (!state.first && view === state.view) {
            const d = wanted(state.tw ? state.tw.to : state.cur);
            // stepping onto a file of the page you are on reads it: the click enters `cat whoami`, the same line hovering it typed
            if (
                d !== (state.tw ? state.tw.b : state.at) &&
                walkTo(d) &&
                !state.fromTerm &&
                !IDLE.on &&
                NODES[d].kind === "leaf" &&
                FILES[d]
            )
                echo("cat " + d, FILES[d], VIEWS[view].path);
            focusFollow(d);
            state.fromTerm = false;
            return;
        }
        if (state.tw) finishTween(true);
        const prev = state.view,
            V = VIEWS[view],
            first = state.first;
        state.view = view;
        if (!first) state.prev = prev; // OLDPWD: what `cd -` goes back to
        app.dataset.view = view;
        app.dataset.mode = V.mode;
        FRAME.duck = false;
        applyMapMode(first);
        $$("#pane > [data-view]").forEach((s) => {
            s.hidden = s.dataset.view !== view;
        });
        $("#termpath").textContent = `bolin@chi:${V.path}`;
        document.title = V.title;
        $$("#nav a").forEach((a) => {
            if (a.dataset.section === V.section) a.setAttribute("aria-current", "page");
            else a.removeAttribute("aria-current");
        });
        for (const id of IDS) els[id].classList.toggle("loc", id === V.node);
        state.sel = undefined;
        select(null);
        setProbe(null);
        hideCallout();
        if (HOLD.id) holdRelease();
        pane.scrollTop = 0;
        const from = state.cur,
            to = layout(view),
            dest = wanted(to);
        markSeen(view);
        showLoc(dest);
        let ghosted = false;
        if (first || calm() || !from) {
            app.dataset.proj = to.proj;
            applyStageVars(to);
            $("#tpath").textContent = V.path;
            state.cur = to;
            render();
            arrive(dest, true);
        } else {
            if (from === to) {
                app.dataset.proj = to.proj;
                applyStageVars(to);
            }
            decode($("#tpath"), V.path, 240);
            startTween(from, to, state.at, dest);
            paneTx();
            SFX.play("tx");
            if (from === to && to.pan) setCam(camFor(to, view), true); // panning stage: head for the region as the marker sets off
        }
        if (!first) {
            announce(V.path);
            if (!state.fromTerm) ghosted = echo(HIST.via || "cd " + V.cd, [V.path], VIEWS[prev].path, () => syncPrompt(true)); // Back says `cd -` when that is what it was
        }
        if (!ghosted) syncPrompt(false);
        if (!first && narrow()) stepAside(); // the drawer is over the pane: whether the command was typed or tapped on the map, it steps aside so the page is seen
        state.fromTerm = false;
        buildGauge();
        ANCH.el = null;
        if (V.mode === "read" && document.activeElement !== cmd && !LAST.touch) pane.focus({ preventScroll: true });
        state.first = false;
        focusFollow(dest);
        rehover();
        pendSync();
        addJob(portraitJob);
    }
    function relayout() {
        if (state.tw) finishTween(true);
        lcache.key = "";
        const to = layout(state.view);
        app.dataset.proj = to.proj;
        applyStageVars(to);
        const at = state.at === "hub" || (to.n[state.at] && to.n[state.at].show > 0.5) ? state.at : VIEWS[state.view].node;
        state.cur = to;
        render();
        syncSlabs();
        arrive(at, true);
        C.boxDirty = true;
        C.slotDirty = true;
        addJob(cursorJob);
    }

    /* ---------------- history: one entry per place you chose to go. Back and Forward walk the marker and say `cd -`. ---------------- */
    // Every entry carries its index (kc), its view (v) and the view of the entry under it (p). Going straight back to the place you
    // just came from (esc, a back link, clicking the parent) pops that entry instead of stacking a new one. The title's spawn
    // replaces the entry it is on. Attract mode never touches history while it wanders, and adds at most one entry when you take over.
    const HIST = { i: 0, via: "", say: "", t: 0 };
    const hstate = () => {
        try {
            const s = history.state;
            return s && typeof s.kc === "number" ? s : null;
        } catch (e) {
            return null;
        }
    };
    function histPut(view, replace, from) {
        const s = hstate(),
            put = (url) => {
                if (replace) history.replaceState({ kc: HIST.i, v: view, p: s ? s.p : null }, "", url);
                else history.pushState({ kc: HIST.i + 1, v: view, p: from }, "", url);
            };
        try {
            put(VIEWS[view].url + (DEV ? location.search : ""));
        } catch (e) {
            return;
        } // a sandboxed frame may refuse: the walk still happens
        if (!replace) HIST.i++;
    }
    function travel(view) {
        if (view === state.view) {
            go(view);
            return;
        }
        const s = hstate();
        if (s && s.kc > 0 && s.p === view) {
            HIST.say = "cd " + VIEWS[view].cd;
            clearTimeout(HIST.t); // the answer comes back as a popstate; if it never does, stack after all
            HIST.t = setTimeout(() => {
                if (!HIST.say) return;
                HIST.say = "";
                histPut(view, false, state.view);
                go(view);
            }, 400);
            history.back();
            return;
        }
        histPut(view, false, state.view);
        go(view);
    }
    window.addEventListener("popstate", (e) => {
        const view = parseView(),
            s = e.state && typeof e.state.kc === "number" ? e.state : null,
            say = HIST.say;
        HIST.say = "";
        clearTimeout(HIST.t);
        if (app.classList.contains("title") || app.classList.contains("booting")) endBoot();
        if (IDLE.on) attractStop();
        if (!s) {
            // an entry this page did not make (a fragment typed by hand): a new entry, an ordinary cd
            HIST.i++;
            try {
                history.replaceState({ kc: HIST.i, v: view, p: state.view }, "");
            } catch (err) {
                /* the walk still happens */
            }
            go(view);
            return;
        }
        HIST.i = s.kc;
        if (view === state.view) return;
        HIST.via = say || (view === state.prev ? "cd -" : "cd " + VIEWS[view].cd);
        go(view);
        HIST.via = "";
    });

    function select(id) {
        if (id && !NODES[id]) id = null;
        if (state.sel === id && state.selAt === state.at) return;
        state.sel = id;
        state.selAt = state.at;
        const loc = state.at;
        let up = [],
            down = [];
        if (id && id !== loc) {
            const r = route(loc, id);
            up = r.up;
            down = r.down;
        }
        const hops = up.length + down.length;
        for (const k of IDS) {
            roads[k].classList.toggle("lit", up.includes(k) || down.includes(k));
            roads[k].classList.toggle("rev", up.includes(k));
            els[k].classList.toggle("sel", k === id);
        }
        els.hub.classList.toggle("sel", id === "hub");
        $$("#pane [data-node]").forEach((r) => r.classList.toggle("hot", !!id && r.dataset.node === id));
        $("#r-sel").textContent = !id ? "--" : id === loc ? NODES[id].path : `${NODES[id].path} · ${hops} ${hops === 1 ? "hop" : "hops"}`;
    }

    // contact is a place on the map, not a page: the marker walks there and the four ways out answer in turn
    function flashExits() {
        const foot = $$(".footer .links a");
        KIDS.contact.forEach((id, i) =>
            later(
                () => {
                    const on = state.cur.n[id] && state.cur.n[id].show > 0.5 && !state.tw;
                    if (on) {
                        restart(els[id], "pass");
                        hit(els[id]);
                    }
                    point([on ? els[id] : null, foot[i]], true);
                    SFX.play("step", i);
                },
                40 + i * 90,
            ),
        );
    }
    function visitContact(quiet) {
        const lines = ["bolinzhu701@gmail.com", "linkedin.com/in/bolin-zhu", "github.com/zhu-bolin", "Bolin-Zhu-Resume.pdf"];
        if (!quiet) echo("contact", lines, VIEWS[state.view].path);
        announce("contact: " + lines.join(", "));
        termPeek(["contact"].concat(KIDS.contact)); // the drawer is open over that corner: lift the map first, so the walk itself is seen
        if (!walkTo("contact", { done: flashExits })) flashExits();
    }

    // activation
    document.addEventListener("click", (e) => {
        if (BOOT.swallow) {
            BOOT.swallow = false;
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        if (PAN.swallow) {
            PAN.swallow = false;
            e.preventDefault();
            e.stopPropagation();
            return;
        } // that press was a drag of the stage, not a click
        const t = e.target.closest ? e.target : null;
        if (!t) return;
        if (C.halo) {
            // the press landed in a target's halo, with the brackets already round it: it is a press on that target
            const h = C.halo;
            C.halo = null;
            if (h.isConnected && !t.closest(SEL)) {
                e.preventDefault();
                activate(h);
                later(rehover, 0);
                return;
            }
        }
        const I0 = t.closest(SEL),
            box0 = I0 ? (UPB.el === I0 && UPB.box ? UPB.box : boxOf(I0)) : null; // read before the click changes the page under it (nav: at the release, see upBox)
        const nodeEl = t.closest(".node"),
            n = nodeEl && NODES[nodeEl.dataset.id];
        if (n && n.kind === "fog") {
            const id = nodeEl.dataset.id;
            if ((e.detail === 0 && !TP.synth) || wasHold(id)) return; // keys are handled on keyup; a hold was a scan, not a knock
            slabTap(id);
        } else if (n && n.kind === "lock") {
            if (e.detail !== 0) slabTap(nodeEl.dataset.id);
        } // keys are handled on keyup
        else if (n && n.cmd) visitContact();
        else if (t.closest("#monitor")) {
            state.want = "hub";
            travel("home");
        } else {
            const row = t.closest("#pane [data-slab]");
            if (row && !wasHold(row.dataset.slab)) slabTap(row.dataset.slab);
            const a = t.closest('a[href^="#/"]'),
                to = a && viewForPath(a.getAttribute("href"));
            if (to && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) {
                e.preventDefault();
                const nid = a.dataset.id || a.dataset.node;
                state.want = nid && NODES[nid] ? nid : null;
                travel(to);
            } else if (t.closest("#skip")) {
                e.preventDefault();
                pane.focus();
            }
        }
        if (state.denyFlag) state.denyFlag = false;
        else if (I0) {
            SFX.play("confirm");
            bezel(box0);
        }
    });

    // what a click on el does, for a press that did not land on it (the halo)
    function activate(el) {
        const fid = fogIdOf(el) || lockIdOf(el);
        if (fid && (el.classList.contains("node") || el.dataset.slab)) {
            if (!wasHold(fid)) slabTap(fid);
            if (state.denyFlag) state.denyFlag = false;
            else {
                SFX.play("confirm");
                bezel(el);
            }
            return;
        }
        el.click();
    }

    /* ---------------- the bezel answers, and commands point ---------------- */
    // confirm: the frame edge nearest the target blinks once (two hard steps, 180ms), with a bright notch where the target sits along it.
    // The frame is the titlebar rule, the console rule (the footer rule for footer links), the two outer edges and the pane divider.
    const bzEl = $("#bz");
    function bezel(what) {
        if (calm() || !what) return;
        const b = Array.isArray(what) ? what : boxOf(what);
        if (!(b[2] - b[0]) && !(b[3] - b[1])) return;
        const cx = (b[0] + b[2]) / 2,
            cy = (b[1] + b[3]) / 2;
        const A = app.getBoundingClientRect(),
            P = panewrap.getBoundingClientRect();
        let edges;
        if (narrow()) {
            // the split frames: the bar's rule, the prompt's rule, the two outer edges and the rule between the map and the page
            const Tb = $(".titlebar").getBoundingClientRect(),
                K = consoleEl.getBoundingClientRect(),
                S = stage.getBoundingClientRect(),
                top = R(Tb.bottom) - 1,
                bot = R(K.top);
            edges = [
                ["h", top, Tb.left, Tb.right, Math.abs(cy - top)],
                ["h", bot, K.left, K.right, Math.abs(cy - bot)],
                ["v", R(A.left), A.top, A.bottom, Math.abs(cx - A.left)],
                ["v", R(A.right) - 1, A.top, A.bottom, Math.abs(cx - A.right)],
            ];
            if (app.dataset.split === "side") edges.push(["v", R(S.right) - 1, S.top, S.bottom, Math.abs(cx - S.right)]);
            else {
                const yy = app.dataset.pos === "bottom" ? R(S.top) : R(S.bottom) - 1;
                edges.push(["h", yy, A.left, A.right, Math.abs(cy - yy)]);
            }
        } else {
            const B = $(".body").getBoundingClientRect(),
                F = $(".footer").getBoundingClientRect();
            const top = R(B.top) - 1,
                bot = cy > F.top ? R(F.top) : R(B.bottom),
                inBody = cy > B.top && cy < B.bottom;
            edges = [
                ["h", top, A.left, A.right, Math.abs(cy - top)],
                ["h", bot, A.left, A.right, Math.abs(cy - bot)],
                ["v", R(A.left), A.top, A.bottom, Math.abs(cx - A.left)],
                ["v", R(A.right) - 1, A.top, A.bottom, Math.abs(cx - A.right)],
            ];
            if (inBody && P.width) edges.push(["v", R(P.left), B.top, B.bottom, Math.abs(cx - P.left)]);
        }
        const e = edges.sort((p, q) => p[4] - q[4])[0],
            line = bzEl.children[0],
            notch = bzEl.children[1];
        const put = (el, x, y, w, h) => {
            el.style.transform = `translate(${R(x)}px,${R(y)}px)`;
            el.style.width = R(w) + "px";
            el.style.height = R(h) + "px";
        };
        if (e[0] === "h") {
            const x0 = Math.max(e[2], b[0] - 10),
                x1 = Math.min(e[3], b[2] + 10);
            put(line, e[2], e[1], e[3] - e[2], 1);
            put(notch, x0, e[1], Math.max(24, x1 - x0), 1);
        } else {
            const y0 = Math.max(e[2], b[1] - 10),
                y1 = Math.min(e[3], b[3] + 10);
            put(line, e[1], e[2], 1, e[3] - e[2]);
            put(notch, e[1], y0, 1, Math.max(24, y1 - y0));
        }
        restart(bzEl, "go");
    }
    // point: light something a command referred to. A plain highlight for 900ms (that is all reduced motion gets), plus one ping.
    function point(list, quiet) {
        list.forEach((el, i) => {
            if (!el) return;
            later(() => {
                el.classList.add("pt");
                if (!calm() && !quiet) {
                    el.classList.remove("ping");
                    void el.getBoundingClientRect();
                    el.classList.add("ping");
                }
                clearTimeout(el._pt);
                el._pt = later(() => el.classList.remove("pt", "ping"), 900);
            }, i * 70);
        });
    }
    const nodeEls = (ids) => ids.map((id) => (id === "hub" ? monitor : state.cur.n[id] && state.cur.n[id].show > 0.5 ? els[id] : null));
    function pulseRoads(ids) {
        ids.forEach((id, i) => {
            const r = roads[id];
            if (!r || !state.cur.n[id] || state.cur.n[id].show < 0.5) return;
            later(() => {
                r.classList.add("pt");
                if (!calm()) {
                    r.classList.remove("pulse");
                    void r.getBoundingClientRect();
                    r.classList.add("pulse");
                }
                clearTimeout(r._pt);
                r._pt = later(() => r.classList.remove("pt", "pulse"), 700);
            }, i * 80);
        });
    }

    /* ---------------- attract mode: left alone on the home map, the marker goes for a walk. The page does not. ---------------- */
    // About 40 seconds without input, on the home map only; never in a reading view, never under reduced motion, never while the
    // console is in use. Only the marker moves: the pane stays on the page it was left on, nothing is written to the scrollback,
    // history is never touched, and nothing is counted as seen. Any input ends it in that same event, before the input is handled:
    // the marker is put back where it stood, so the click or key you woke it with does exactly what it would have done.
    const IDLE = { ms: 40000, last: Date.now(), on: false, step: 0, t: 0, from: "hub" };
    const WANDER = [
        ["projects", 1300],
        ["sentiment", 1500],
        ["blog", 1500],
        ["001", 1400],
        ["about", 1500],
        ["whoami", 1300],
        ["history", 1400],
        ["contact", 1900],
        ["hub", 2400],
    ];
    const mapUp = () =>
        !calm() &&
        !narrow() &&
        !document.hidden &&
        !!state.cur &&
        state.cur.proj === "map" &&
        app.dataset.mode === "map" &&
        !app.classList.contains("title") &&
        !app.classList.contains("booting");
    const idleOk = () =>
        mapUp() &&
        !LAST.touch &&
        state.view === "home" &&
        !TOUR.on &&
        !app.classList.contains("term-open") &&
        document.activeElement !== cmd &&
        !cmd.value &&
        !HOLD.id &&
        !C.down &&
        !PAN.drag;
    function idleCheck() {
        if (!IDLE.on && Date.now() - IDLE.last >= IDLE.ms && idleOk()) attractStart();
    }
    function attractStart() {
        if (IDLE.on) return;
        IDLE.on = true;
        IDLE.step = 0;
        IDLE.from = state.at;
        app.classList.add("attract");
        const tag = $("#demotag");
        tag.textContent = "idle · any input takes over";
        tag.hidden = false;
        if (C.tgt) release();
        select(null);
        hideCallout();
        pendSync();
        attractStep();
    }
    function attractStep() {
        if (!IDLE.on) return;
        if (!mapUp() || app.classList.contains("term-open")) {
            attractStop();
            return;
        }
        const [id, dwell] = WANDER[IDLE.step % WANDER.length],
            c = state.cur;
        IDLE.step++;
        if (id !== "hub" && (!c.n[id] || c.n[id].show < 0.5)) {
            IDLE.t = later(attractStep, 80);
            return;
        }
        select(id); // the road ahead lights first, then the marker takes it
        IDLE.t = later(() => {
            if (!IDLE.on) return;
            walkTo(id, id === "contact" ? { done: flashExits } : null);
            IDLE.t = later(attractStep, dwell + 420);
        }, 520);
    }
    function attractStop() {
        if (!IDLE.on) return;
        IDLE.on = false;
        clearTimeout(IDLE.t);
        app.classList.remove("attract");
        $("#demotag").hidden = true;
        if (state.tw) finishTween(true);
        select(null);
        // back to where it was left: the same page (it never changed) and the same node under the marker
        const back =
            IDLE.from === "hub" || (state.cur.n[IDLE.from] && state.cur.n[IDLE.from].show > 0.5) ? IDLE.from : VIEWS[state.view].node;
        if (state.at !== back) {
            clearTrail();
            arrive(back, true, true);
        }
        pendSync();
        rehover();
    }
    // registered before every other input handler, on the capture side, so control is back before anything else reads the event
    function wakeInput() {
        IDLE.last = Date.now();
        if (IDLE.on) attractStop();
    }
    ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"].forEach((ev) =>
        window.addEventListener(ev, wakeInput, { capture: true, passive: true }),
    );
    // the tab going out of sight is not somebody taking over: stop, and put the map back the way it was left
    document.addEventListener("visibilitychange", () => {
        IDLE.last = Date.now();
        if (IDLE.on) attractStop();
    });

    /* ---------------- the portrait reacts: a few pixels of parallax behind the glass, and a tear when the pointer is flicked ---------------- */
    // Map views only. The picture eases toward its offset (an exponential approach: it cannot pass its target) and goes back to
    // rest in a reading view. Under reduced motion and ?still it only ever writes the rest position.
    const PORT = { x: 0, y: 0, sp: 0, lx: 0, ly: 0, has: false, tearT: 0, set: "" };
    const tearEls = [$(".glitch1", monitor), $(".glitch2", monitor)];
    function portraitJob(now, dt) {
        const live = !calm() && C.in && !LAST.touch && onMap() && app.dataset.mode === "map" && !!state.cur;
        let tx = 0,
            ty = 0;
        if (live) {
            const r = monitor.getBoundingClientRect(),
                u = Math.min(1.5, state.cur.u || 1),
                cl = (v) => Math.max(-1, Math.min(1, v));
            tx = -cl((C.x - (r.left + r.width / 2)) / (window.innerWidth * 0.5)) * 4 * u;
            ty = -cl((C.y - (r.top + r.height / 2)) / (window.innerHeight * 0.5)) * 3 * u;
            const v = PORT.has ? (Math.hypot(C.x - PORT.lx, C.y - PORT.ly) / dt) * 1000 : 0;
            PORT.lx = C.x;
            PORT.ly = C.y;
            PORT.has = true;
            PORT.sp = PORT.sp * 0.6 + v * 0.4;
            if (PORT.sp > 2600 && now - PORT.tearT > 700 && !document.hidden) {
                PORT.tearT = now;
                tear(PORT.sp, u);
            }
        } else {
            PORT.has = false;
            PORT.sp = 0;
        }
        const k = 1 - Math.exp(-dt / 130);
        PORT.x += (tx - PORT.x) * k;
        PORT.y += (ty - PORT.y) * k;
        const rest = Math.abs(tx - PORT.x) + Math.abs(ty - PORT.y) < 0.05;
        if (rest) {
            PORT.x = tx;
            PORT.y = ty;
        }
        const s = PORT.x.toFixed(1) + "," + PORT.y.toFixed(1);
        if (s !== PORT.set) {
            PORT.set = s;
            monitor.style.setProperty("--px", PORT.x.toFixed(1) + "px");
            monitor.style.setProperty("--py", PORT.y.toFixed(1) + "px");
        }
        return !rest || PORT.sp > 40;
    }
    // two slices of the picture slip sideways for three hard frames, further the faster the flick, and are gone
    function tear(sp, u) {
        const d = R(Math.min(16, 5 + sp / 500) * u),
            o = { duration: 200 * SLOW, easing: "steps(3, end)" };
        // perf: once it has ended, the tear is cancelled and the slice's own glitch loop is seeked to the time it is already at.
        // A finished script animation left on the element keeps that CSS loop (same properties) on the main thread for the rest
        // of the session, one frame per vsync; cancel alone or the seek alone does not hand it back to the compositor.
        // While the loop was on the main thread Chrome drew the slice afresh whenever the camera's scale changed, so from its
        // first tear on the slice is one of the layers redraw() keeps fresh: it looks as it did before.
        tearEls.forEach((el, i) => {
            if (!el || !el.animate) return;
            const s = i ? 1 : -1;
            const a = el.animate(
                [
                    { transform: `translateX(${s * d}px)`, opacity: 1 },
                    { transform: `translateX(${R(-s * d * 0.5)}px)`, opacity: 1 },
                    { transform: "translateX(0px)", opacity: 0 },
                ],
                o,
            );
            a.onfinish = () => {
                a.cancel();
                el.getAnimations().forEach((c) => {
                    const at = c.currentTime; // set to the time it is already at: the seek alone hands it back
                    c.currentTime = at;
                });
                redraw(el);
            };
        });
    }

    // log filters also dim the map
    const FCSS = document.createElement("style");
    FCSS.textContent = ["post", "proj", "notes"]
        .map(
            (f) =>
                `.app[data-view="home"][data-filter="${f}"] .node:not([data-type="${f}"]):not([data-kind="exit"]) > * { opacity: 0.32; }`,
        )
        .join("\n");
    document.head.append(FCSS);
    $$("#filters button").forEach((b) => b.addEventListener("click", () => setFilter(b.dataset.f)));
    function setFilter(f) {
        app.dataset.filter = f;
        $$("#filters button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.f === f)));
        let total = 0;
        $$("#log .lgroup").forEach((g) => {
            let n = 0;
            $$(".row", g).forEach((r) => {
                const on = f === "all" || r.dataset.type === f;
                r.hidden = !on;
                r.style.display = on ? "" : "none";
                if (on) n++;
            });
            g.style.display = n ? "" : "none";
            countTo($(".cnt", g), n, String);
            total += n;
            const vis = $$(".row", g).filter((r) => !r.hidden);
            $$(".row", g).forEach((r) => r.classList.toggle("last", r === vis[vis.length - 1]));
        });
        countTo($("#logcount"), total, (v) => `${v} ${v === 1 ? "entry" : "entries"} · selected work`);
        decode($("#logfilter"), "filter: " + f, 200);
        if (!calm()) {
            restart(pane, "refilter");
            clearTimeout(txT);
            txT = later(() => pane.classList.remove("refilter"), 500);
        }
    }
    $("#logcount")._n = 5;
    $$("#log .cnt").forEach((c) => {
        c._n = 3;
    });

    /* ---------------- the cursor: a host that tracks, locks and tags. The glyph is a skin. ---------------- */
    // SKIN REGISTRY. One key per skin whose markup sits at <!-- SKIN MARKUP --> (a <div class="skin skin-KEY"> inside #cur) and whose
    // CSS sits at /* SKIN CSS */ (scoped under html[data-cursor="KEY"]). This is also the order the c key and the title-bar button
    // cycle through; "os" (the native cursor) always comes last. ?cursor=KEY and the console's `cursor KEY` pick one by name.
    const SKINS = ["arrow", "prompt", "waypoint", "beam"];
    // Optional hooks, only if a design needs them: window.KC_SKINS[KEY] = { onState(state, prev) {}, onMove(vx, vy, speed) {} }.
    // The skin blocks sit in the <script> marked SKIN HOOKS, above this one.
    // onState fires when #cur[data-s] changes; onMove fires on frames where the hotspot moved (px per second). Keep them tiny.
    window.KC_SKINS = window.KC_SKINS || {};
    const skinHook = (name, a, b, c) => {
        const k = window.KC_SKINS[root.dataset.cursor];
        if (k && typeof k[name] === "function") {
            try {
                k[name](a, b, c);
            } catch (e) {
                /* a skin never breaks the host */
            }
        }
    };
    // optional data on the same object: idleBox and pressBox, [left, top, right, bottom] offsets from the hotspot at --cs 1, say where the
    // unlocked brackets rest around this skin's glyph (the default fits the arrow, whose hotspot is its top-left tip).
    const skinBox = (name, d) => {
        const k = window.KC_SKINS[root.dataset.cursor],
            b = k && k[name];
        return Array.isArray(b) && b.length === 4 ? b : d;
    };
    // `reach` is the skin's largest footprint over a slab (the deny glyph and the hold gauge), same units. The tag keeps clear of it.
    function glyphRect() {
        const at = HOLD.at && HOLD.via === "key" ? HOLD.at : C.in && C.via !== "key" ? [C.x, C.y] : null;
        if (!at) return null;
        const g = C.kind === "deny" || HOLD.id ? skinBox("reach", [-20, -20, 20, 20]) : [-8, -8, 8, 8],
            cs = C.cs;
        return {
            left: at[0] + g[0] * cs,
            top: at[1] + g[1] * cs,
            right: at[0] + g[2] * cs,
            bottom: at[1] + g[3] * cs,
            width: 1,
            height: 1,
            w: 3,
        };
    }
    const skinKey = (k) => (k === "os" || k === "native" || k === "0" ? "os" : SKINS.includes(k) ? k : null);
    const SEL = 'a[href], button, input, textarea, [data-cur="link"], [data-cur="deny"], [tabindex="0"]';
    const curEl = $("#cur"),
        brkEl = $("#brk"),
        brkI = $$("#brk i"),
        tagEl = $("#tag"),
        fxEl = $("#fx"),
        xhv = $("#xhv"),
        xhh = $("#xhh"),
        ghostEls = $$("#ghosts i");
    const C = {
        x: -100,
        y: -100,
        in: false,
        on: false,
        fake: false,
        mouse: false,
        skin: skinKey(Q.get("cursor")) || skinKey(store.get("bz-cur")) || SKINS[0],
        cs: 1,
        bs: 7,
        tgt: null,
        via: "",
        kind: "idle",
        box: null,
        boxDirty: false,
        B: [0, 0, 0, 0],
        hasB: false,
        down: false,
        moved: false,
        slot: 0,
        slotDirty: false,
        tagW: 0,
        tagH: 15,
        hist: [],
        lp: null,
    };
    C.halo = null; // the target whose halo a press landed in, from button down to the click
    const PAN = { drag: null, swallow: false };
    let input = "ptr";
    // what the host needs to know about the active skin's bracket and tag sizes (a skin may restyle both)
    function measureCursor() {
        C.bs = (C.on && brkI[0].offsetWidth) || R(7 * C.cs);
        if (tagEl.textContent) {
            C.tagW = tagEl.offsetWidth;
            C.tagH = tagEl.offsetHeight || R(15 * C.cs);
        } else C.tagH = R(15 * C.cs);
        C.slotDirty = true;
    }
    // --cs: 1 up to 1440 wide, rising to 1.5 at 1920 and wider. Skins, brackets, tag and afterimages all scale by it.
    function setCursorScale() {
        C.cs = Math.round(Math.max(1, Math.min(1.5, 1 + (window.innerWidth - 1440) / 960)) * 20) / 20;
        root.style.setProperty("--cs", String(C.cs));
        measureCursor();
        addJob(cursorJob);
    }
    function applyCursorMode() {
        // the glyph is a mouse's: shown where the primary pointer is fine, or once a mouse has moved on a touch device, and
        // never while a finger is the pointer that spoke last
        C.on = C.skin !== "os" && !RM.matches && (C.fake || ((FINE.matches || C.mouse) && !LAST.touch)) === true;
        root.classList.toggle("hudcur", C.on);
        root.dataset.cursor = C.on ? C.skin : "os";
        root.classList.toggle("mousey", !!C.mouse);
        const can = !RM.matches && (FINE.matches || C.fake || !!C.mouse); // touch and reduced motion keep the native cursor: say so
        $("#curbtn").setAttribute("aria-pressed", String(C.on));
        $("#curbtn").disabled = !can;
        $("#curv").textContent = C.on ? C.skin : "os";
        $("#curbtn").setAttribute("aria-label", "cursor " + $("#curv").textContent);
        measureCursor();
        if (C.on) {
            skinHook("onState", curEl.dataset.s, null);
            addJob(cursorJob);
        }
    }
    function setSkin(k) {
        k = skinKey(k);
        if (!k) return false;
        C.skin = k;
        store.set("bz-cur", k);
        applyCursorMode();
        return true;
    }
    function cycleSkin() {
        const order = SKINS.concat("os");
        setSkin(order[(order.indexOf(C.skin) + 1) % order.length]);
    }
    // where the native cursor is forced (reduced motion, touch) there is nothing to step through: the answer is os, and the pick is kept
    function stepSkin() {
        const can = !RM.matches && (FINE.matches || C.fake || !!C.mouse);
        if (can) cycleSkin();
        echo("cursor " + (can ? C.skin : "os"), ["cursor: " + (can ? C.skin : "os")], VIEWS[state.view].path);
    }
    $("#curbtn").addEventListener("click", stepSkin);
    function boxOf(el) {
        if (el.classList.contains("node")) {
            let r = null;
            for (const c of el.children) {
                if (c.classList.contains("ring")) continue;
                const b = c.getBoundingClientRect();
                if (!b.width) continue;
                r = r
                    ? [Math.min(r[0], b.left), Math.min(r[1], b.top), Math.max(r[2], b.right), Math.max(r[3], b.bottom)]
                    : [b.left, b.top, b.right, b.bottom];
            }
            if (r && !calloutEl.hidden && calloutEl.dataset.id === el.dataset.id) {
                const b = calloutEl.getBoundingClientRect();
                r = [Math.min(r[0], b.left), Math.min(r[1], b.top), Math.max(r[2], b.right), Math.max(r[3], b.bottom)];
            } // its open sheet is part of it
            if (r) return r;
        }
        const b = el.getBoundingClientRect();
        return [b.left, b.top, b.right, b.bottom];
    }
    function tagFor(el) {
        const id = el.dataset.id || el.dataset.node,
            n = id && NODES[id];
        if (n) {
            // pane rows: the hop count is in the sel readout, a tag would sit on body copy. A slab's row is the exception: it takes
            // the same hold as the slab on the map, so it has to say so (the tag sits in the free end of its first line).
            if (
                !el.classList.contains("node") &&
                !el.classList.contains("monitor") &&
                !el.classList.contains("name") &&
                el.closest("#pane") &&
                !(el.dataset.slab && closedKind(id))
            )
                return "";
            if (n.kind === "lock") return "permission denied";
            if (n.kind === "fog")
                return scanned.has(id)
                    ? ""
                    : HOLD.id === id
                      ? "scan " + String(Math.floor(SCAN[id] * 100)).padStart(2, "0") + "%"
                      : "hold to scan";
            if (n.kind === "exit") return n.path + " ↗";
            if (n.cmd) return "$ " + n.cmd;
            const loc = state.at;
            if (id === loc) return n.path;
            const h = hopsTo(loc, id);
            return `${h} ${h === 1 ? "hop" : "hops"}`;
        }
        if (el.matches('a[target="_blank"]')) {
            try {
                return new URL(el.href).hostname.replace(/^www\./, "") + " ↗";
            } catch (e) {
                return "";
            }
        }
        if (el.matches('a[href^="mailto:"]')) return "mailto";
        return "";
    }
    // perf: the tag is one line of a monospace face (nowrap), so a new text of the same length as the one already measured is the
    // same size: the measured width and height are kept and the forced layout is skipped. "scan 00%" to "scan 99%" are all 8
    // long, so a hold no longer forces a layout on every frame. Anything else (another length, a non-ASCII glyph such as the
    // arrow of an exit, nothing measured yet) is measured as before.
    const TAGMONO = /^[\x20-\x7e]+$/;
    function setTag(txt) {
        const old = tagEl.textContent;
        if (old !== txt) {
            tagEl.textContent = txt;
            if (!(C.tagW > 0 && txt.length === old.length && TAGMONO.test(txt) && TAGMONO.test(old))) {
                C.tagW = txt ? tagEl.offsetWidth : 0;
                if (txt) C.tagH = tagEl.offsetHeight || C.tagH;
            }
        }
        C.slotDirty = true;
        addJob(cursorJob);
    }
    // where the tag may sit: below the bracket box by default, and wherever it covers the least when a neighbour is in the way.
    // The seventh place is inside the box, at the right end of its first line: a row in the pane has rows above and below it,
    // and that end of the row is the one spot that is empty.
    const tagSlots = (x0, y0, x1, y1, w, h) => [
        [x0, y1 + 5],
        [x0, y0 - h - 5],
        [x1 + 8, y0 + 3],
        [x1 - w, y1 + 5],
        [x1 - w, y0 - h - 5],
        [x0 - w - 8, y0 + 3],
        [x1 - w - 10, y0 + 9],
    ];
    // what a tag has to keep off around target t: the other nodes and the plates on the map, the rows above and below a row and
    // its own words, the lines of copy around a link, the frame's bars
    function tagObs(t, words) {
        // words: the rows around a row count by their words, not their boxes (a finger's tag is scored by the area it covers)
        const obs = [],
            add = (el) => {
                if (!el || el === t || el.contains(t) || t.contains(el)) return;
                const b = el.getBoundingClientRect();
                if (b.width && b.height) obs.push(b);
            };
        const text = (root) =>
            $$("span", root).forEach((el) => {
                if (el.children.length || !el.firstChild) return;
                const rg = document.createRange();
                rg.selectNodeContents(el);
                for (const b of rg.getClientRects()) if (b.width && b.height) obs.push(b);
            });
        const row = pane.contains(t) && t.classList.contains("row");
        if (stage.contains(t)) {
            for (const id of IDS) {
                const el = els[id];
                if (el === t || el.style.visibility === "hidden") continue;
                for (const ch of el.children) if (!ch.classList.contains("ring")) add(ch);
            }
            [
                monitor,
                els.hub,
                $("#hubtag"),
                $("#hubprompt"),
                $(".hub-motd"),
                panewrap,
                player.classList.contains("dock") || player.classList.contains("hide") ? null : player,
            ].forEach(add);
            $$(".hud", stage).forEach(add);
        } else if (row) {
            for (const el of t.parentNode.children) {
                if (words && el !== t && el.classList.contains("row")) text(el);
                else add(el);
            } // the rows above and below, the header, the footer line
            $$("span", t).forEach((el) => {
                // and its own text, by the line: a cell is wider than the words in it
                if (el.children.length || !el.firstChild) return;
                const rg = document.createRange();
                rg.selectNodeContents(el);
                for (const b of rg.getClientRects()) if (b.width && b.height) obs.push(b);
            });
        }
        const copy = !row && pane.contains(t) ? t.closest(".reading, .blk, .head3") : null;
        if (copy) {
            // a link in running copy: the lines of text around it, glyph box by glyph box
            const tb = t.getBoundingClientRect(),
                rg = document.createRange();
            for (const ch of copy.querySelectorAll("p, li, div")) {
                const cb = ch.getBoundingClientRect();
                if (cb.bottom < tb.top - 60 || cb.top > tb.bottom + 60) continue;
                rg.selectNodeContents(ch);
                for (const b of rg.getClientRects()) {
                    if (b.width < 12 || !b.height) continue;
                    if (b.left >= tb.left - 1 && b.right <= tb.right + 1 && b.top >= tb.top - 2 && b.bottom <= tb.bottom + 2) continue;
                    obs.push(b);
                } // not the link itself, not a full stop
            }
        }
        [$(".titlebar"), $("#console")].forEach(add); // nothing hangs over the frame's own bars
        return { obs, row, copy };
    }
    function pickSlot() {
        C.slotDirty = false;
        if (!C.tgt || !C.box || !C.tagW) return;
        const { obs, row, copy } = tagObs(C.tgt);
        const gr = glyphRect();
        if (gr) obs.push(gr); // the glyph itself: a tag under the scan gauge cannot be read
        const b = C.box,
            x0 = b[0] - 5,
            y0 = b[1] - 4,
            x1 = b[2] + 5,
            y1 = b[3] + 4,
            w = C.tagW,
            h = C.tagH,
            vw = window.innerWidth,
            vh = window.innerHeight;
        const cand = tagSlots(x0, y0, x1, y1, w, h);
        let best = 0,
            bestHits = 1e9;
        (row ? [6, 0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5]).forEach((i) => {
            // a pane row takes its own free corner first: the other places are other rows, or the map
            const [x, y] = cand[i];
            let hits = x < 2 || y < 2 || x + w > vw - 2 || y + h > vh - 2 ? 1e7 : 0;
            for (const o of obs) {
                const ox = Math.min(x + w, o.right + 3) - Math.max(x, o.left - 3),
                    oy = Math.min(y + h, o.bottom + 1) - Math.max(y, o.top - 1);
                if (ox > 0 && oy > 0) hits += (o.w || 1) * (60 + ox * oy);
            } // a clean place still wins in the old order; among the rest, the one that covers the least
            if (hits < bestHits) {
                bestHits = hits;
                best = i;
            }
        });
        C.slot = copy && bestHits > 0 ? -1 : best; // in running copy the tag is only shown where it covers no words: reading comes first
    }
    function setCurState() {
        // the glyph says what is under the pointer; a lock taken by the keyboard is shown by the brackets and the tag, not by a far-off glyph
        const kind = HOLD.id && HOLD.via === "key" ? "deny" : C.via === "key" ? "idle" : C.kind,
            pressable = kind === "idle" || kind === "link",
            s = C.down && pressable ? "press" : kind,
            prev = curEl.dataset.s;
        if (s !== prev) {
            curEl.dataset.s = s;
            skinHook("onState", s, prev);
        }
        brkEl.classList.toggle("lock", !!C.tgt);
        brkEl.classList.toggle("deny", C.kind === "deny" && !!C.tgt);
        brkEl.classList.toggle("press", C.down);
        tagEl.classList.toggle("deny", C.kind === "deny");
    }
    function acquire(el, via) {
        C.tgt = el;
        C.via = via;
        el.classList.add("acq");
        C.box = boxOf(el);
        C.boxDirty = false;
        if (via === "key" || !C.in || !C.hasB) {
            const b = C.box;
            C.B = [b[0] - 16, b[1] - 16, b[2] + 16, b[3] + 16];
            C.hasB = true;
        }
        // the same answer from everything that can take the lock, by pointer or by focus: brackets snap, the target flashes once,
        // the tag says what it is, and the console line types what it would run
        if (!calm()) {
            restart(brkEl, "snap", el, "acqf");
            clearTimeout(el._acqf);
            el._acqf = later(() => el.classList.remove("acqf"), 240);
        }
        PRE.el = null;
        brkEl.classList.remove("pre");
        SFX.play(via === "key" ? "move" : "tick");
        setTag(tagFor(el));
        pendSync();
        addJob(cursorJob);
    }
    function release() {
        if (!C.tgt) return;
        C.tgt.classList.remove("acq");
        C.tgt = null;
        C.box = null;
        C.via = "";
        setTag("");
        pendSync();
        addJob(cursorJob);
    }
    // MAGNETIC PRE-LOCK. Within PRE.reach px of something acquirable (scaled by --cs) the idle brackets leave the pointer and
    // frame the target early: a loose frame, one shade up from idle, pulled toward the pointer by PRE.lean of the gap that is
    // left, so it leans out to meet the hand and squares up as the hand arrives. The brackets chase that goal with the same
    // exponential ease they always use (each frame closes a fraction of what is left, so they cannot pass it). Contact is the
    // ordinary acquire: the frame tightens, brightens and flashes. The pointer itself is never moved or slowed. Host class: #brk.pre.
    const PRE = { el: null, box: null, d: 0, sx: 0, sy: 0, reach: 30, lean: 0.25 };
    function prelock() {
        let best = null,
            bb = null,
            bd = 1e9,
            bs = [0, 0];
        const reach = PRE.reach * C.cs;
        if (C.in && !C.tgt && C.kind === "idle" && !C.down && !PAN.drag && !calm() && !app.classList.contains("booting")) {
            const tried = new Set();
            for (const r of [0.34, 0.67, 1])
                for (let a = 0; a < 8; a++) {
                    const t = document.elementFromPoint(
                            C.x + Math.cos((a * Math.PI) / 4) * reach * r,
                            C.y + Math.sin((a * Math.PI) / 4) * reach * r,
                        ),
                        I = t && t.closest ? t.closest(SEL) : null;
                    if (!I || tried.has(I)) continue;
                    tried.add(I);
                    if (I.matches("input, textarea") || I.disabled) continue; // the console line is a strip, not a target to lean on
                    const b = boxOf(I),
                        gx = C.x - Math.max(b[0], Math.min(b[2], C.x)),
                        gy = C.y - Math.max(b[1], Math.min(b[3], C.y)),
                        dist = Math.hypot(gx, gy); // the gap to its nearest point
                    if (dist < bd) {
                        bd = dist;
                        best = I;
                        bb = b;
                        bs = [gx, gy];
                    }
                }
        }
        if (best && bd <= reach) {
            PRE.el = best;
            PRE.box = bb;
            PRE.d = bd / reach;
            PRE.sx = bs[0] * PRE.lean;
            PRE.sy = bs[1] * PRE.lean;
        } else PRE.el = null;
        brkEl.classList.toggle("pre", !!PRE.el);
    }
    // PENDING COMMAND. What the locked target would run if you clicked it, as the console would take it. Empty when a click there
    // is not a command (an exit, a filter, a waypoint) or would change nothing.
    function pendFor(el) {
        if (!el || !el.dataset || IDLE.on || app.classList.contains("title") || app.classList.contains("booting")) return "";
        if (el.id === "sndbtn") return "sound " + (SFX.on ? "off" : "on");
        if (el.id === "curbtn") {
            const order = SKINS.concat("os");
            return "cursor " + order[(order.indexOf(C.skin) + 1) % order.length];
        }
        const slab = el.dataset.slab || (el.classList.contains("node") ? fogIdOf(el) || lockIdOf(el) : null);
        if (slab) return shut(slab) ? "cd " + slab : ""; // a knock is `cd a`, and the answer is permission denied
        const id = el.dataset.id || el.dataset.node,
            n = id ? NODES[id] : null;
        if (n && n.cmd) return n.cmd;
        if (n && n.kind === "exit") return "";
        const href = el.getAttribute("href") || "";
        const view = el === monitor ? "home" : viewForPath(href) || (n ? n.view : null); // a row goes where its link says
        if (!view || !VIEWS[view]) return "";
        if (view !== state.view) return "cd " + VIEWS[view].cd;
        return n && n.kind === "leaf" && FILES[id] && id !== state.at && el.classList.contains("node") ? "cat " + id : "";
    }
    function pendSync() {
        pendSet(C.tgt ? pendFor(C.tgt) : "");
    }
    function hover(t) {
        // while the map is being drawn (the 1.3s after the title) nothing on it can be seen yet, so nothing is locked or leaned
        // toward: the pointer is read again the moment the draw ends (endBoot)
        const el = t && t.nodeType === 1 && !app.classList.contains("booting") ? t : null;
        let I = el ? el.closest(SEL) : null,
            halo = false;
        if (!I && el && C.halo) {
            if (C.halo.isConnected && nearBox(C.halo)) {
                I = C.halo;
                halo = true;
            } else C.halo = null;
        } // pressed in a target's halo: it holds the lock until the button comes up
        const kind = !el
            ? "idle"
            : I
              ? I.matches("input, textarea")
                  ? "caret"
                  : I.dataset.cur === "deny"
                    ? "deny"
                    : "link"
              : el.closest('[data-cur="text"]')
                ? "text"
                : "idle";
        const tgt = kind === "link" || kind === "deny" ? I : null;
        C.kind = kind;
        if (tgt !== C.tgt || (tgt && C.via !== "ptr")) {
            release();
            if (tgt) acquire(tgt, "ptr");
        }
        const s = halo ? I.closest("[data-node], [data-id]") : el ? el.closest("[data-node], [data-id]") : null,
            sid = s ? s.dataset.id || s.dataset.node : null;
        const fid = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.id : null;
        select(sid || (input === "key" ? fid : null) || null);
        // the crosshair runs edge to edge whenever the pointer is over the map, including the margins outside the frame
        const onMap =
            !!el &&
            state.cur &&
            state.cur.proj === "map" &&
            app.dataset.mode === "map" &&
            (stage.contains(el) || el === document.body || el === root);
        root.classList.toggle("xhon", onMap && C.on);
        const fogId = sid && NODES[sid] && NODES[sid].kind === "fog" ? sid : null;
        if (fogId) {
            const pt = s.classList.contains("node") && !halo ? fogPoint(C.x, C.y) : null;
            setProbe(pt ? { id: fogId, x: pt.x, y: pt.y } : { id: fogId, all: true });
        } else if (FOG.probe && !FOG.probe.key) setProbe(null);
        if (HOLD.id && HOLD.via === "ptr" && HOLD.id !== fogId) holdRelease(); // slid off the slab: the scan lets go
        setCurState();
    }
    // re-read what is under a pointer that did not move (the map moved instead). While the keyboard is driving, the focus keeps the lock:
    // a mouse resting somewhere on the page must not take the brackets away from it.
    function rehover() {
        if (input === "key" && C.via === "key") {
            select(state.sel);
            return;
        }
        if (C.in && (C.fake || !TOUR.on)) hover(document.elementFromPoint(C.x, C.y));
    }
    // is the pointer still within reach of this element's box (a little past the pre-lock's own reach, so a held press does not drop it)
    function nearBox(el) {
        const b = boxOf(el),
            gx = C.x - Math.max(b[0], Math.min(b[2], C.x)),
            gy = C.y - Math.max(b[1], Math.min(b[3], C.y));
        return Math.hypot(gx, gy) <= PRE.reach * C.cs * 1.3;
    }
    function ptr(x, y, target) {
        C.x = x;
        C.y = y;
        C.in = true;
        C.moved = true;
        input = "ptr";
        hover(target);
        addJob(cursorJob);
        addJob(portraitJob);
    }
    function cursorJob(now, dt) {
        if (TA.el) return false; // a finger has the brackets: they are set once, where it landed
        if (!C.on) {
            curEl.classList.add("off");
            brkEl.classList.add("off");
            ghostEls.forEach((g) => {
                g.style.opacity = 0;
            });
            // native cursor (picked, or forced by reduced motion): the tag alone still answers for a slab, by pointer or by focus
            const say = !!C.tgt && !!tagEl.textContent && !LAST.touch && !!fogIdOf(C.tgt);
            root.classList.toggle("tagonly", say);
            tagEl.classList.toggle("off", !say);
            if (say) {
                C.tagW = tagEl.offsetWidth;
                C.tagH = tagEl.offsetHeight || C.tagH;
                if (C.boxDirty || !C.box) C.box = boxOf(C.tgt);
                pickSlot();
                const b = C.box,
                    P = tagSlots(R(b[0] - 5), R(b[1] - 4), R(b[2] + 5), R(b[3] + 4), C.tagW, C.tagH)[C.slot];
                tagEl.style.transform = `translate3d(${R(P[0])}px,${R(P[1])}px,0)`;
            }
            C.moved = false;
            C.boxDirty = false;
            return false;
        }
        root.classList.remove("tagonly");
        const park = HOLD.id && HOLD.via === "key" ? HOLD.at : null; // a keyboard hold: the glyph sits on the slab
        curEl.classList.toggle("off", !C.in && !park);
        if (park) curEl.style.transform = `translate3d(${park[0]}px,${park[1]}px,0)`;
        let trailing = false;
        if (C.in) {
            if (!park) curEl.style.transform = `translate3d(${R(C.x)}px,${R(C.y)}px,0)`; // whole pixels: the skins are drawn on the pixel grid
            if (C.lp && (C.lp[0] !== C.x || C.lp[1] !== C.y)) {
                const vx = ((C.x - C.lp[0]) / dt) * 1000,
                    vy = ((C.y - C.lp[1]) / dt) * 1000;
                skinHook("onMove", vx, vy, Math.hypot(vx, vy));
            }
            C.lp = [C.x, C.y];
            if (root.classList.contains("xhon")) {
                xhv.style.transform = `translateX(${R(C.x)}px)`;
                xhh.style.transform = `translateY(${R(C.y)}px)`;
            }
            // afterimages: three stepped echoes of the hotspot, visible only while it is moving fast
            C.hist.unshift([C.x, C.y]);
            if (C.hist.length > 7) C.hist.pop();
            ghostEls.forEach((g, i) => {
                const q = C.hist[(i + 1) * 2],
                    far = q ? Math.abs(q[0] - C.x) + Math.abs(q[1] - C.y) : 0;
                if (far > 18 && C.kind !== "caret" && C.kind !== "text") {
                    g.style.transform = `translate3d(${R(q[0])}px,${R(q[1])}px,0)`;
                    g.style.opacity = (0.5 - i * 0.15).toFixed(2);
                    trailing = true;
                } else {
                    g.style.opacity = 0;
                    if (far > 0.5) trailing = true;
                }
            });
        } else {
            C.hist.length = 0;
            C.lp = null;
            ghostEls.forEach((g) => {
                g.style.opacity = 0;
            });
        }
        let box = null;
        const cs = C.cs,
            bs = C.bs;
        if (C.moved || C.boxDirty || (PRE.el && (C.tgt || !C.in))) prelock(); // only when the pointer or the page under it moved
        if (C.tgt) {
            if (C.boxDirty || !C.box) C.box = boxOf(C.tgt);
            const b = C.box,
                p = C.down ? 1 : 5;
            box = [b[0] - p, b[1] - p + 1, b[2] + p, b[3] + p - 1];
        } else if (C.in && C.kind === "idle") {
            const ib = C.down ? skinBox("pressBox", [-9, -9, 9, 9]) : skinBox("idleBox", [-8, -8, 24, 24]);
            box = [C.x + ib[0] * cs, C.y + ib[1] * cs, C.x + ib[2] * cs, C.y + ib[3] * cs];
            if (PRE.el && !C.down) {
                const b = PRE.box,
                    p = (8 + 4 * PRE.d) * cs;
                box = [b[0] - p + PRE.sx, b[1] - p + PRE.sy, b[2] + p + PRE.sx, b[3] + p + PRE.sy];
            } // the loose frame, leaning out to meet the pointer
        }
        brkEl.classList.toggle("off", !box);
        tagEl.classList.toggle("off", !box || !C.tgt);
        let settled = true;
        if (box) {
            if (!C.hasB) {
                C.B = box.slice();
                C.hasB = true;
            }
            const k = calm() ? 1 : 1 - Math.exp(-dt / (C.tgt ? 30 : 42));
            let d = 0;
            for (let i = 0; i < 4; i++) {
                C.B[i] += (box[i] - C.B[i]) * k;
                d = Math.max(d, Math.abs(box[i] - C.B[i]));
            }
            if (d < 0.4) C.B = box.slice();
            else settled = false;
            const x0 = R(C.B[0]),
                y0 = R(C.B[1]),
                x1 = R(C.B[2]),
                y1 = R(C.B[3]);
            brkI[0].style.transform = `translate3d(${x0}px,${y0}px,0)`;
            brkI[1].style.transform = `translate3d(${x1 - bs}px,${y0}px,0)`;
            brkI[2].style.transform = `translate3d(${x0}px,${y1 - bs}px,0)`;
            brkI[3].style.transform = `translate3d(${x1 - bs}px,${y1 - bs}px,0)`;
            if (C.tgt) {
                const w = C.tagW,
                    S = tagSlots(x0, y0, x1, y1, w, C.tagH);
                // the pointer slid across a slab until its glyph sat on the tag: the tag takes another slot (it does not move otherwise)
                if (!C.slotDirty && C.moved && w && C.kind === "deny") {
                    const q = S[C.slot] || S[0],
                        g = glyphRect();
                    if (g && q[0] < g.right + 3 && q[0] + w > g.left - 3 && q[1] < g.bottom + 1 && q[1] + C.tagH > g.top - 1)
                        C.slotDirty = true;
                }
                if (C.slotDirty) pickSlot();
                if (C.slot < 0) tagEl.classList.add("off"); // no place for it that covers no words (a link in running copy)
                const P = S[C.slot] || S[0];
                tagEl.style.transform = `translate3d(${R(P[0])}px,${R(P[1])}px,0)`;
            }
        } else C.hasB = false;
        const busy = !settled || C.moved || C.boxDirty || trailing;
        C.moved = false;
        C.boxDirty = false;
        return busy;
    }
    function burst(x, y, n, reach) {
        if (calm() || document.hidden) return;
        const RAYS = [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
                [1, 1],
                [-1, 1],
                [1, -1],
                [-1, -1],
            ],
            base = (reach || (n > 4 ? 22 : 12)) * C.cs;
        for (let i = 0; i < n; i++) {
            const d = RAYS[i % 8],
                dist = base + ((i * 7) % 11),
                sz = i % 3 === 0 ? 3 : 2,
                el = document.createElement("i");
            el.style.width = el.style.height = sz + "px";
            fxEl.append(el);
            if (!el.animate) {
                el.remove();
                continue;
            }
            el.animate(
                [
                    { transform: `translate(${x - 1}px,${y - 1}px)`, opacity: 1 },
                    { transform: `translate(${x - 1 + d[0] * dist}px,${y - 1 + d[1] * dist}px)`, opacity: 0 },
                ],
                { duration: 320 * SLOW, easing: "cubic-bezier(0.1,0.7,0.3,1)" },
            ).onfinish = () => el.remove();
        }
        if (n < 4) return;
        const ring = document.createElement("b");
        fxEl.append(ring);
        if (!ring.animate) {
            ring.remove();
            return;
        }
        ring.animate(
            [
                { transform: `translate(${x}px,${y}px) scale(0.2)`, opacity: 1 },
                { transform: `translate(${x}px,${y}px) scale(${(base / 22).toFixed(2)})`, opacity: 0 },
            ],
            { duration: 280 * SLOW, easing: "cubic-bezier(0.1,0.7,0.3,1)" },
        ).onfinish = () => ring.remove();
    }
    function hit(el) {
        if (calm() || !el || el.matches("input, textarea")) return;
        restart(el, "hit");
        later(() => el.classList.remove("hit"), 320);
    }
    function pressAt(x, y, target) {
        C.down = true;
        setCurState();
        const I = target && target.closest ? target.closest(SEL) : null;
        let reach = 0;
        if (I) {
            const b = boxOf(I);
            reach = Math.max(18, Math.min(40, Math.min(b[2] - b[0], b[3] - b[1]) * 0.7 + 8));
        } // the burst is sized to what was hit
        hit(I);
        burst(x, y, I ? (reach > 28 ? 12 : 8) : 4, reach);
        SFX.play("press");
        addJob(cursorJob);
        HOLD.last = { id: null, p: 0, done: false };
        const f = target && target.closest ? target.closest('.node[data-kind="fog"], #pane [data-slab]') : null,
            fid = f ? fogIdOf(f) : null;
        if (fid) {
            const pt = f.classList.contains("node") ? fogPoint(x, y) : null;
            holdStart(fid, "ptr", pt ? { id: fid, x: pt.x, y: pt.y } : { id: fid, all: true });
        }
    }
    function releasePress() {
        panEnd();
        if (HOLD.id && HOLD.via === "ptr") holdRelease();
        if (C.halo)
            later(() => {
                if (C.halo) {
                    C.halo = null;
                    rehover();
                }
            }, 0); // the click (if there is one) comes first and takes it
        if (!C.down) return;
        C.down = false;
        setCurState();
        addJob(cursorJob);
    }
    // Panning: only when the layout says the figure is larger than the stage. The world follows the pointer one to one inside its
    // bounds and stops where the hand stops: no inertia, nothing to overshoot. A slab never starts a drag (a press there is a scan).
    function panStart(e) {
        const c = state.cur;
        if (!c || !c.pan || app.dataset.mode !== "map" || state.tw || e.pointerType === "touch" || !e.target.closest || C.halo) return;
        if (!stage.contains(e.target) || e.target.closest('.node[data-kind="fog"], .hud')) return;
        PAN.drag = { x: e.clientX, y: e.clientY, cx: CAM.x, cy: CAM.y, moved: false };
    }
    function panMove(e) {
        const g = PAN.drag,
            dx = e.clientX - g.x,
            dy = e.clientY - g.y;
        if (!g.moved && Math.hypot(dx, dy) > 5) {
            g.moved = true;
            app.classList.add("panning");
            if (C.tgt) release();
            hideCallout();
        }
        if (g.moved) setCam(clampCam(state.cur, { k: 1, x: g.cx + dx, y: g.cy + dy }), false);
        return g.moved;
    }
    function panEnd() {
        const g = PAN.drag;
        if (!g) return;
        PAN.drag = null;
        app.classList.remove("panning");
        if (g.moved) {
            PAN.swallow = true;
            later(() => {
                PAN.swallow = false;
            }, 60);
            rehover();
        }
    }
    /* ---------------- the touch model: what a finger gets instead of a cursor ----------------
       Finger down on a target: the brackets snap round it and a tag names what it would run, set above the finger. Finger up
       within 24px: that is the tap, and it runs. A slab is held, not tapped: the hold starts where the finger landed (on a row
       in the pane, after a beat that tells it from a scroll), the fog breaks away from that point, and one plate on a stem,
       clear of the finger, counts it up; the title bar repeats the figure. Letting go early lets the fog grow back. A quick tap
       on a slab, or any tap on the locked door, is a knock. There is no swipe to step and no drag: the map window takes taps
       and holds only, the pane owns its own scroll. */
    const TA = { el: null, box: null, x: 0, y: 0, pend: "", t: 0 };
    const TP = {
        id: -1,
        x: 0,
        y: 0,
        t: 0,
        el: null,
        moved: false,
        slab: null,
        link: false,
        arm: 0,
        stale: 0,
        title: false,
        btn: null,
        commit: null,
        fb: 0,
        block: -1e9,
        synth: false,
    };
    const SG = { el: $("#sgauge"), id: null, t: 0 };
    const slabOf = (el) => (el && (el.classList.contains("node") || el.dataset.slab) ? fogIdOf(el) : null);
    // a log entry whose line is still a redaction bar: it is a link (a tap goes to the listing) and, for a finger, the same hold opens it
    const logSlabOf = (el) => (el && el.classList.contains("lrow") && $(".redact.bar", el) ? fogIdOf(el) : null);
    function setTouch(on) {
        if (LAST.touch === on) return;
        LAST.touch = on;
        root.classList.toggle("touch", on);
        if (on) {
            C.in = false;
            C.kind = "idle";
            if (C.via === "ptr") release();
            select(null);
            if (FOG.probe && !FOG.probe.key && !FOG.probe.touch) setProbe(null);
            hideCallout();
            root.classList.remove("xhon");
            ghostOff();
        } else touchRelease();
        applyCursorMode();
        setCurState();
        addJob(cursorJob);
        pendSync();
    }
    function mouseSeen() {
        if (C.mouse && !LAST.touch) return;
        C.mouse = true;
        if (LAST.touch) setTouch(false);
        else applyCursorMode();
    }
    // the window a target lives in: the map window, the pane, or the whole frame. A finger's tag and its scan plate stay inside it.
    function ownerRect(el) {
        const o = el && stage.contains(el) ? stage : el && panewrap.contains(el) ? panewrap : null;
        if (!o) return [0, 0, window.innerWidth, window.innerHeight];
        const r = o.getBoundingClientRect();
        return [r.left, r.top, r.right, r.bottom];
    }
    // Where a finger's tag sits. Never under the finger. Of the places left (above the target, below it, beside it; for a row
    // in the pane, the free end of its own first line comes first) it takes the one that covers the least of its neighbours.
    function touchTag(txt, deny) {
        tagEl.textContent = txt;
        tagEl.classList.toggle("off", !txt);
        tagEl.classList.toggle("deny", !!deny);
        if (!txt || !TA.box || !TA.el) return;
        const b = TA.box,
            w = tagEl.offsetWidth,
            h = tagEl.offsetHeight || 20,
            vh = window.innerHeight,
            O = ownerRect(TA.el),
            near = (x) => x < TA.x + 34 && x + w > TA.x - 34;
        const fx = (x) => clamp(x, O[0] + 4, Math.max(O[0] + 4, O[2] - w - 4));
        const up = (x) => {
            let y = b[1] - h - 6;
            if (near(x) && TA.y - (y + h) < 26) y = TA.y - 44 - h;
            return [x, y, 0];
        }; // above the target and a fingertip clear of the touch
        const down = (x) => {
            let y = b[3] + 6;
            if (near(x) && y - TA.y < 30) y = TA.y + 44;
            return [x, y, 900];
        }; // below is under the hand: only when everything above is taken
        const cand = [
            up(fx(b[0])),
            up(fx(b[2] - w)),
            [b[0] - w - 8, b[1] + 3, 300],
            [b[2] + 8, b[1] + 3, 300],
            down(fx(b[0])),
            down(fx(b[2] - w)),
        ];
        const { obs, row } = tagObs(TA.el, true);
        cand.push(up(fx((b[0] + b[2] - w) / 2)));
        if (row)
            cand.unshift([b[2] - w - 12, b[1] + 9, -200], [b[2] - w - 12, b[3] - h - 9, -180]); // a row: the free end of its first line, or of its last
        else if (TA.up) {
            // the finger has gone: the answer can be given on the target's own face, where it covers nothing else
            const door = deny || txt === "hold to scan",
                nt = door && TA.el.querySelector(".note"),
                q = nt && nt.getBoundingClientRect(),
                on = !!q && q.width > 0;
            // a door answers on its own slab or stamp, under its name where the figure has two lines: a free spot above it sits in the row of the door above and reads as that door's
            cand.unshift([
                on ? (q.width >= w ? (q.left + q.right - w) / 2 : fx(q.left - 3)) : fx(b[2] - w - 3),
                on ? (q.top + q.bottom - h) / 2 : (b[1] + b[3] - h) / 2,
                door ? -40 : 60,
            ]);
        }
        let best = cand[0],
            bs = 1e12;
        for (const c of cand) {
            const x = c[0],
                y = c[1];
            let sc = c[2] + (x < O[0] + 2 || x + w > O[2] - 2 || y < 4 || y + h > vh - 4 ? 1e7 : 0);
            if (!TA.up && near(x) && y < TA.y + 40 && y + h > TA.y - 24) sc += 1e6; // under the fingertip
            for (const o of obs) {
                const ox = Math.min(x + w, o.right + 2) - Math.max(x, o.left - 2),
                    oy = Math.min(y + h, o.bottom + 1) - Math.max(y, o.top - 1);
                if (ox > 0 && oy > 0) sc += ox * oy;
            }
            if (sc < bs) {
                bs = sc;
                best = c;
            }
        }
        tagEl.style.transform = `translate3d(${R(best[0])}px,${R(clamp(best[1], 4, vh - h - 4))}px,0)`;
    }
    function touchAcquire(el, x, y) {
        clearTimeout(TA.t);
        if (TA.el) TA.el.classList.remove("acq");
        if (C.tgt) release();
        TA.el = el;
        TA.x = x;
        TA.y = y;
        TA.up = false;
        el.classList.add("acq");
        root.classList.add("tacq");
        const b = boxOf(el),
            p = 5,
            x0 = R(b[0] - p),
            y0 = R(b[1] - p),
            x1 = R(b[2] + p),
            y1 = R(b[3] + p),
            bs = 9;
        TA.box = [x0, y0, x1, y1];
        brkI[0].style.transform = `translate3d(${x0}px,${y0}px,0)`;
        brkI[1].style.transform = `translate3d(${x1 - bs}px,${y0}px,0)`;
        brkI[2].style.transform = `translate3d(${x0}px,${y1 - bs}px,0)`;
        brkI[3].style.transform = `translate3d(${x1 - bs}px,${y1 - bs}px,0)`;
        const fid = slabOf(el),
            lid = lockIdOf(el),
            closed = (!!fid && !scanned.has(fid)) || !!lid;
        brkEl.classList.remove("off", "pre", "press");
        brkEl.classList.add("lock");
        brkEl.classList.toggle("deny", closed);
        if (!calm()) {
            restart(brkEl, "snap", el, "acqf");
            clearTimeout(el._acqf);
            el._acqf = later(() => el.classList.remove("acqf"), 240);
        }
        TA.pend =
            el.id === "mapbtn" || el.id === "stripbtn"
                ? app.dataset.map === "full"
                    ? "fold map"
                    : "open map"
                : fid && !scanned.has(fid)
                  ? el.classList.contains("node")
                      ? ""
                      : "hold to scan"
                  : lid && el.classList.contains("node")
                    ? ""
                    : pendFor(el) || tagFor(el); // a slab face is held from the touch (its plate says the rest) and the door answers on the lift: neither wears a tag under the finger
        touchTag(TA.pend, false);
        SFX.play("tick");
    }
    function touchRelease() {
        clearTimeout(TA.t);
        root.classList.remove("tacq");
        if (!TA.el) return;
        TA.el.classList.remove("acq");
        TA.el = null;
        TA.box = null;
        TA.pend = "";
        tagEl.textContent = "";
        tagEl.classList.remove("deny");
        brkEl.classList.remove("press", "deny", "lock");
        C.hasB = false;
        C.slotDirty = true;
        addJob(cursorJob);
    }
    // the plate: 88px from the finger on a 1px stem. Above it by choice; below, or to a side, where the window ends first.
    // Above the finger there is a choice: straight up at 88px, further up its stem, set off to one side of the stem, or docked
    // at the top of its window. It takes the place that covers the least of what is printed there (the readout does not
    // count: the plate says the same thing, and the readout steps out while the plate stands on it).
    function gaugePlace() {
        const g = SG.el,
            w = g.offsetWidth,
            h = g.offsetHeight,
            vh = window.innerHeight,
            x = TP.x,
            y = TP.y,
            tip = 26,
            top = 6;
        const O = ownerRect(TA.el),
            x0 = O[0],
            vw = O[2]; // side to side it keeps to the window of what is being scanned: it never crosses the seam onto the other half
        const lo = x0 + 6,
            hi = Math.max(lo, vw - w - 6),
            yTop = Math.max(top, O[1] + 4),
            ro = $("#readout").getBoundingClientRect();
        let far = 88,
            at = "up",
            gx = clamp(x - w / 2, lo, hi),
            gy = y - far - h;
        const room = y - h - yTop; // how far over the finger the plate can stand and still be inside its window
        if (room >= 56 && TA.el) {
            // 56px clears a fingertip; under that there is no place above
            let obs = [];
            if (panewrap.contains(TA.el)) {
                // a row of the page: the words around it, line by line
                const sec = $(`#pane > [data-view="${state.view}"]`),
                    rg = document.createRange();
                if (sec) {
                    const tw = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
                    let nd;
                    while ((nd = tw.nextNode())) {
                        if (!nd.nodeValue.trim() || TA.el.contains(nd)) continue;
                        rg.selectNodeContents(nd);
                        for (const r of rg.getClientRects()) if (r.width && r.height && r.bottom > yTop && r.top < y) obs.push(r);
                    }
                    $$(".redact.bar, .chip", sec).forEach((el) => {
                        if (TA.el.contains(el)) return;
                        const r = el.getBoundingClientRect();
                        if (r.width && r.height && r.bottom > yTop && r.top < y) obs.push(r);
                    }); // and what is drawn there without being a word
                }
            } else
                obs = tagObs(TA.el, true).obs.filter(
                    (o) => !(Math.abs(o.left - ro.left) < 1 && Math.abs(o.top - ro.top) < 1 && Math.abs(o.right - ro.right) < 1),
                );
            const cover = (cx, cy) => {
                let a = 0;
                for (const o of obs) {
                    const ox = Math.min(cx + w, o.right + 3) - Math.max(cx, o.left - 3),
                        oy = Math.min(cy + h, o.bottom + 2) - Math.max(cy, o.top - 2);
                    if (ox > 0 && oy > 0) a += ox * oy;
                }
                return a;
            };
            const ys = [];
            for (let f = 88; f <= room; f += 22) ys.push(y - f - h);
            ys.push(yTop);
            const xs = [
                [gx, 0],
                [clamp(x - w + 14, lo, hi), 24],
                [clamp(x - 14, lo, hi), 24],
            ];
            let bs = 1e12;
            for (const cy of ys)
                for (const [cx, pen] of xs) {
                    const sc = cover(cx, cy) + pen + Math.abs(y - cy - h - 88) * 1.2;
                    if (sc < bs - 0.5) {
                        bs = sc;
                        gx = cx;
                        gy = cy;
                    }
                }
            far = y - gy - h;
        }
        const sl = far - tip - 3;
        if (gy < yTop) {
            if (y + far + h <= vh - 6) {
                at = "down";
                gy = y + far;
            } else if (x - far - w >= x0 + 6) {
                at = "left";
                gx = x - far - w;
                gy = clamp(y - h / 2, top, vh - h - 6);
            } else {
                at = "right";
                gx = Math.min(x + far, vw - w - 6);
                gy = clamp(y - h / 2, top, vh - h - 6);
            }
        }
        g.dataset.at = at;
        g.style.transform = `translate(${R(gx)}px,${R(gy)}px)`;
        stage.classList.toggle("plated", gx < ro.right + 4 && gx + w > ro.left - 4 && gy < ro.bottom + 2 && gy + h > ro.top - 2);
        g.style.setProperty("--sx", R(clamp(x - gx, 4, w - 5)) + "px");
        g.style.setProperty("--sy", R(clamp(y - gy, 4, h - 5)) + "px");
        g.style.setProperty("--sl", sl + "px");
    }
    function gaugeShow(id, p, mode) {
        const g = SG.el,
            tb = $(".titlebar"),
            pct = Math.min(99, Math.floor(p * 100)),
            name = NODES[id].label.toLowerCase();
        clearTimeout(SG.t);
        $("#sg-l").textContent = mode === "done" ? "decoded" : "scan";
        $("#sg-n").textContent = name;
        $("#sg-p").textContent = String(pct).padStart(2, "0") + "%";
        const lit = mode === "done" ? 10 : Math.floor(p * 10);
        $$("#sg-b i").forEach((s, i) => s.classList.toggle("on", i < lit));
        g.classList.toggle("drain", mode === "drain");
        g.classList.toggle("done", mode === "done");
        if (SG.id !== id) {
            SG.id = id;
            gaugePlace();
        }
        g.classList.remove("off");
        $("#scanro").textContent = mode === "done" ? `decoded ${name}` : `scan ${name} ${String(pct).padStart(2, "0")}%`;
        tb.classList.add("scanning");
        tb.classList.toggle("drain", mode === "drain");
        tb.classList.toggle("done", mode === "done");
    }
    function gaugeOff() {
        clearTimeout(SG.t);
        SG.id = null;
        SG.el.classList.add("off");
        stage.classList.remove("plated");
        $(".titlebar").classList.remove("scanning", "drain", "done");
    }
    // the frame moved, or the page did: nothing stays bracketed, nothing stays held
    function letGo() {
        clearTimeout(TP.arm);
        clearTimeout(TP.stale);
        TP.arm = 0;
        TP.el = null;
        TP.moved = true;
        touchRelease();
        if (HOLD.id) holdRelease();
        gaugeOff();
        C.boxDirty = true;
        C.slotDirty = true;
        addJob(cursorJob);
    }
    function touchDrop() {
        // the finger slid away, a second one came down, or the browser took the drag for a scroll: let go without a word
        TP.moved = true;
        clearTimeout(TP.arm);
        clearTimeout(TP.stale);
        TP.arm = 0;
        TP.block = clock();
        if (HOLD.id && HOLD.via === "touch") holdRelease();
        touchRelease();
    }
    function touchDown(e) {
        const fresh = !LAST.touch; // the first finger on a screen whose first pointer was a mouse
        setTouch(true);
        input = "ptr";
        IDLE.last = Date.now();
        if (!e.isPrimary) {
            touchDrop();
            return;
        } // a second finger is a pinch
        TP.id = e.pointerId;
        TP.x = e.clientX;
        TP.y = e.clientY;
        TP.t = clock();
        TP.moved = false;
        TP.slab = null;
        TP.link = false;
        TP.el = null;
        TP.title = false;
        TP.btn = null;
        clearTimeout(TP.arm);
        clearTimeout(TP.stale);
        TP.arm = 0;
        HOLD.last = { id: null, p: 0, done: false };
        const t = e.target && e.target.closest ? e.target : null;
        if (app.classList.contains("title")) {
            TP.title = true;
            TP.btn = t ? t.closest("[data-start]") : null;
            if (TP.btn) touchAcquire(TP.btn, e.clientX, e.clientY);
            return;
        } // the title waits for the tap, not the touch
        if (app.classList.contains("booting")) endBoot();
        if (fresh) hintSoon(700);
        if (FOG.probe && !FOG.probe.key && !HOLD.id && !scanBusy()) {
            FOG.probe = null;
            kickFog();
        }
        hideCallout(); // a sheet a tap opened stays until the next touch
        const I = t ? t.closest(SEL) : null;
        if (!I || I.disabled || I.matches("input, textarea")) {
            touchRelease();
            return;
        }
        TP.el = I;
        touchAcquire(I, e.clientX, e.clientY);
        const lfid = logSlabOf(I),
            fid = slabOf(I) || lfid;
        if (fid && !scanned.has(fid)) {
            TP.slab = fid;
            TP.link = !!lfid;
            const face = I.classList.contains("node");
            const begin = () => {
                TP.arm = 0;
                if (TP.el !== I || TP.moved) return;
                const pt = face ? fogPoint(TP.x, TP.y) : null;
                holdStart(
                    fid,
                    "touch",
                    pt ? { id: fid, x: pt.x, y: pt.y, touch: true } : { id: fid, all: true, touch: true },
                    HOLD_TOUCH_MS,
                );
            };
            if (face) begin();
            else TP.arm = later(begin, 120); // in a scroller the first moments may still be a scroll
        } else if (!lockIdOf(I))
            TP.stale = later(() => {
                if (TP.el === I && !TP.moved) touchDrop();
            }, 650); // a finger that stays down is resting, not tapping: the brackets let go and the lift does nothing
    }
    function touchMove(e) {
        if (e.pointerId !== TP.id || TP.moved) return;
        if (Math.hypot(e.clientX - TP.x, e.clientY - TP.y) > (TP.arm ? 10 : 24)) touchDrop();
    }
    function touchUp(e) {
        if (e.pointerId !== TP.id) return;
        TP.id = -1;
        clearTimeout(TP.arm);
        clearTimeout(TP.stale);
        TP.arm = 0;
        const I = TP.el,
            dt = clock() - TP.t,
            x = TP.x,
            y = TP.y;
        TP.el = null;
        TA.up = true;
        if (TP.title) {
            TP.title = false;
            touchRelease();
            if (TP.moved || !app.classList.contains("title")) return;
            if (TP.btn && !BOOT.going) {
                BOOT.pick = TP.btn.dataset.start;
                hit(TP.btn);
            }
            BOOT.swallow = true;
            later(() => {
                BOOT.swallow = false;
            }, 500);
            startGame();
            burst(x, y, 8);
            return;
        }
        const r = HOLD.id && HOLD.via === "touch" ? holdRelease() : HOLD.last;
        if (!I || TP.moved || !I.isConnected) {
            if (TP.moved) TP.block = clock();
            touchRelease();
            return;
        } // let go of earlier (a drag, a rest, the frame turning under the finger): the lift is not a tap on whatever is there now
        const lid = lockIdOf(I),
            sid = TP.slab,
            link = TP.link;
        TP.slab = null;
        TP.link = false;
        if (link) {
            // a redacted log entry: a hold was a scan (or the start of one) and goes nowhere; a tap is the link it always was
            if (scanned.has(sid) || (r.id === sid && r.p >= 0.22) || dt >= 500) {
                TP.block = clock();
                clearTimeout(TA.t);
                TA.t = later(touchRelease, scanned.has(sid) ? 500 : 0);
                return;
            }
        } else if (sid || lid) {
            // a slab or the locked door: the press was a scan, the start of one, or a knock. Never a click on the page.
            const id = sid || lid;
            TP.block = clock();
            if (lid || (!scanned.has(id) && !(r.id === id && r.p >= 0.22) && dt < 500)) {
                deny(id);
                state.denyFlag = false;
                clearTimeout(TA.t);
                // a knocked slab then says what it does take, where a pointer would have read it before the click
                if (lid) TA.t = later(touchRelease, 1000);
                else
                    TA.t = later(() => {
                        if (!TA.el || !TA.up || scanned.has(id)) {
                            touchRelease();
                            return;
                        }
                        brkEl.classList.remove("deny");
                        touchTag("hold to scan", false);
                        TA.t = later(touchRelease, 1300);
                    }, 800);
            } else {
                clearTimeout(TA.t);
                TA.t = later(touchRelease, scanned.has(id) ? 500 : 0);
            }
            return;
        }
        // the tap: the brackets go heavy, sparks leave the touch point, and the click that follows does the work
        TP.commit = I;
        brkEl.classList.add("press");
        burst(x, y, 8);
        hit(I);
        clearTimeout(TA.t);
        TA.t = later(touchRelease, 200);
        clearTimeout(TP.fb);
        if (!I.matches('a[target="_blank"], a[href^="mailto:"]'))
            TP.fb = setTimeout(() => {
                // a tap that wobbled past the browser's own slop gets no click from it: this is that click
                if (TP.commit !== I) return;
                TP.commit = null;
                TP.block = clock();
                if (I.isConnected) {
                    TP.synth = true;
                    try {
                        I.click();
                    } finally {
                        TP.synth = false;
                    }
                }
            }, 90);
    }
    // clicks while a finger drives: the tap's own click passes; whatever a slab press, a drag or a late duplicate throws up does not
    window.addEventListener(
        "click",
        (e) => {
            if (TP.synth || !e.isTrusted || e.detail === 0) return;
            if (TP.commit) {
                clearTimeout(TP.fb);
                TP.commit = null;
                return;
            }
            if (LAST.touch && clock() - TP.block < 700) {
                e.preventDefault();
                e.stopPropagation();
            }
        },
        true,
    );
    // a long press must not raise the callout or a selection on the map, a slab's row, the title or the quick commands
    window.addEventListener(
        "contextmenu",
        (e) => {
            if (LAST.touch && e.target.closest && e.target.closest(".stage, .row[data-slab], #tcard, .chips, .titlebar, .console"))
                e.preventDefault();
        },
        true,
    );
    window.addEventListener(
        "pointermove",
        (e) => {
            if (e.pointerType === "touch") {
                touchMove(e);
                return;
            }
            if (TOUR.on) return;
            mouseSeen();
            if (PAN.drag && panMove(e)) {
                C.x = e.clientX;
                C.y = e.clientY;
                C.in = true;
                C.moved = true;
                addJob(cursorJob);
                return;
            }
            ptr(e.clientX, e.clientY, e.target);
        },
        { passive: true },
    );
    stage.addEventListener(
        "wheel",
        (e) => {
            const c = state.cur;
            if (!c || !c.pan || app.dataset.mode !== "map" || app.classList.contains("title") || state.tw) return;
            e.preventDefault();
            setCam(clampCam(c, { k: 1, x: CAM.x - e.deltaX, y: CAM.y - e.deltaY }), false);
            rehover();
        },
        { passive: false },
    );
    window.addEventListener(
        "pointerdown",
        (e) => {
            if (TOUR.on && e.isTrusted) tourAbort();
            if (e.pointerType === "touch") {
                touchDown(e);
                return;
            }
            if (e.isTrusted) mouseSeen();
            if (app.classList.contains("title")) {
                const b = e.target.closest ? e.target.closest("[data-start]") : null;
                if (b && !BOOT.going) {
                    BOOT.pick = b.dataset.start;
                    hit(b);
                }
                BOOT.swallow = true;
                later(() => {
                    BOOT.swallow = false;
                }, 500);
                startGame();
                burst(e.clientX, e.clientY, 8);
                return;
            }
            if (app.classList.contains("booting")) endBoot();
            if (e.pointerType !== "touch") ptr(e.clientX, e.clientY, e.target);
            if (e.button === 0) {
                // THE HALO COUNTS. When the brackets have already framed a target from a few pixels out (the pre-lock), a press there
                // is a press on that target: it takes the lock, flashes, holds a scan, and the click that follows activates it.
                const direct = e.target.closest ? e.target.closest(SEL) : null;
                C.halo =
                    !direct && e.pointerType !== "touch" && PRE.el && PRE.el.isConnected && C.kind === "idle" && !C.tgt && nearBox(PRE.el)
                        ? PRE.el
                        : null;
                if (C.halo) hover(e.target);
                pressAt(e.clientX, e.clientY, C.halo || e.target);
                panStart(e);
            }
        },
        true,
    );
    // nav: the click that follows a mouse release reads its target's box "before the click changes the page". By then the release
    // itself has changed the glyph, and with the hardware glyph that is a new cursor on the root, which restyles every element:
    // the read forced that whole restyle (about 2ms) inside the click handler, and go() forced a second one over the pane a
    // moment later. The box is read here, first thing in the same task and before the release changes anything, and the click
    // uses it if it is for the same target. Nothing between the two moves that target. Cleared when the task is over.
    const UPB = { el: null, box: null, t: 0 };
    function upBox(e) {
        const I = e.target && e.target.closest ? e.target.closest(SEL) : null;
        UPB.el = I;
        UPB.box = I && I.isConnected ? boxOf(I) : null;
        clearTimeout(UPB.t);
        UPB.t = setTimeout(() => {
            UPB.el = null;
            UPB.box = null;
        }, 0);
    }
    window.addEventListener(
        "pointerup",
        (e) => {
            if (e.pointerType === "touch") touchUp(e);
            else {
                upBox(e);
                releasePress();
            }
        },
        true,
    );
    window.addEventListener(
        "pointercancel",
        (e) => {
            if (e.pointerType === "touch") {
                if (e.pointerId === TP.id) {
                    TP.id = -1;
                    touchDrop();
                }
            } else releasePress();
        },
        true,
    );
    root.addEventListener("mouseleave", () => {
        if (TOUR.on) return;
        C.in = false;
        C.kind = "idle";
        if (C.via === "ptr") release();
        select(
            input === "key" && document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.id || null : null,
        );
        if (FOG.probe && !FOG.probe.key) setProbe(null);
        hideCallout();
        if (HOLD.via === "ptr") holdRelease();
        root.classList.remove("xhon");
        setCurState();
        addJob(cursorJob);
    });
    window.addEventListener("contextmenu", () => {
        if (!LAST.touch) releasePress();
    });
    window.addEventListener("blur", () => {
        KEYS.held = null;
        if (HOLD.id) holdRelease();
        releasePress();
    });
    pane.addEventListener(
        "scroll",
        () => {
            C.boxDirty = true;
            addJob(cursorJob);
            rehover();
            duckSync();
        },
        { passive: true },
    );
    ["touchstart", "touchmove", "touchend", "wheel", "pointerdown", "keydown"].forEach((ev) =>
        pane.addEventListener(
            ev,
            () => {
                DUCK.user = clock();
            },
            { passive: true },
        ),
    ); // a hand on the page
    stage.addEventListener(
        "scroll",
        () => {
            C.boxDirty = true;
            C.slotDirty = true;
            addJob(cursorJob);
            rehover();
            railCue();
        },
        { passive: true },
    );
    document.addEventListener("focusin", (e) => {
        if (input !== "key" || TERM.quiet) return;
        const I = e.target.closest ? e.target.closest(SEL) : null;
        if (C.via === "key" || I) release();
        if (FOG.probe && FOG.probe.key) setProbe(null);
        hideCallout();
        if (!I || I.matches("input, textarea")) {
            setCurState();
            return;
        }
        C.kind = I.dataset.cur === "deny" ? "deny" : "link";
        acquire(I, "key");
        const id = I.dataset.id || I.dataset.node || null;
        select(id);
        if (id && NODES[id] && NODES[id].kind === "fog") setProbe({ id, all: true, key: true });
        setCurState();
    });
    document.addEventListener("focusout", (e) => {
        if (HOLD.via === "key" && HOLD.id) holdRelease();
        if (C.via !== "key" || C.tgt !== e.target) return;
        release();
        select(null);
        if (FOG.probe && FOG.probe.key) setProbe(null);
        C.kind = "idle";
        setCurState();
    });

    /* ---------------- keyboard: arrows walk the roads, enter opens where you stand ---------------- */
    const typing = (t) => t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    const KEYS = { held: null };
    function focusNode(id) {
        const el = id === "hub" ? els.hub : els[id];
        el.focus({ preventScroll: true });
        if (state.cur.proj === "tree" && !narrow() && id !== "hub") {
            const l = $(".lbl", el);
            if (l && l.scrollIntoView) l.scrollIntoView({ block: "nearest" });
        }
    }
    function navMove(key) {
        const c = state.cur,
            ae = document.activeElement,
            here = ae && ae.dataset && ae.dataset.id && (ae.dataset.id === "hub" || c.n[ae.dataset.id]) ? ae.dataset.id : null;
        const cur = here || (state.tw && state.tw.same ? state.tw.b : state.at);
        let next = c.nav[cur] && c.nav[cur][key];
        if (next && next !== "hub" && (!c.n[next] || c.n[next].show < 0.5)) next = null;
        if (!next) {
            if (!here) focusNode(cur);
            SFX.play("tick");
            return;
        }
        focusNode(next);
        camFollow(nodeRect(next, c), true); // whatever takes the focus is brought on screen, slabs included
        // the marker follows the focus along the road. It does not step onto a locked slab: that takes a scan, not a walk.
        if (!closedKind(next)) walkTo(next, { key: true });
        else if (KEYS.held === key)
            later(() => {
                if (KEYS.held === key && !state.tw) navMove(key);
            }, 190);
    }
    window.addEventListener(
        "keydown",
        (e) => {
            if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
            if (TOUR.on && e.isTrusted) tourAbort();
            // on the title any key starts the game, but the browser's own keys stay the browser's: chords, F1 to F12 (reload, full screen, dev tools)
            if (app.classList.contains("title")) {
                if (e.ctrlKey || e.metaKey || e.altKey || /^F\d{1,2}$/.test(e.key)) return;
                e.preventDefault();
                e.stopPropagation();
                titleKey(e);
                return;
            }
            if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
            if (app.classList.contains("booting")) endBoot();
            input = "key";
            if (e.key === "Escape") {
                if (app.classList.contains("term-open")) {
                    closeTerm();
                    return;
                }
                if (typing(e.target)) {
                    e.target.blur();
                    return;
                }
                const home = VIEWS[state.view].node;
                if (state.at !== home && walkTo(home)) {
                    if (stage.contains(document.activeElement)) focusNode(home);
                    return;
                } // cd .. from a child you walked onto
                const par = NODES[home].parent;
                if (par) travel(NODES[par].view);
                else if (state.view === "missing") travel("home"); // nothing here: up is home
                return;
            }
            if (typing(e.target)) return;
            if (e.key === "Enter" || e.key === " ") {
                const I = e.target.closest ? e.target.closest(SEL) : null,
                    fid = I ? fogIdOf(I) : null;
                if (fid && (I.classList.contains("node") || I.dataset.slab)) {
                    // hold to scan, tap to knock: a slab on the map or its row in the listing
                    e.preventDefault();
                    if (!e.repeat) {
                        hit(I);
                        SFX.play("press");
                        KEYS.fogTap = holdStart(fid, "key", { id: fid, all: true, key: true }) ? null : fid;
                        KEYS.fog = fid;
                    }
                    return;
                }
                const lid = I ? lockIdOf(I) : null;
                if (lid) {
                    e.preventDefault();
                    if (!e.repeat) {
                        hit(I);
                        SFX.play("press");
                        KEYS.fog = lid;
                        KEYS.fogTap = lid;
                    }
                    return;
                } // a locked door: the key coming up is the knock
                if (I) {
                    if (!e.repeat) {
                        hit(I);
                        SFX.play("press");
                    }
                    return;
                }
            }
            if (e.key === "/" || e.key === "`") {
                e.preventDefault();
                openTerm();
                return;
            }
            if (e.key.startsWith("Arrow")) {
                // arrows walk from wherever the focus happens to be (a title-bar button, a pane row, nothing at all): the first press
                // takes the focus to the marker's road. Only a file being read keeps them, for scrolling, unless the focus is in its rail.
                const ae = document.activeElement,
                    inStage = !!ae && stage.contains(ae);
                if ((app.dataset.mode === "read" || !mapShown()) && !inStage) return;
                e.preventDefault();
                if (e.repeat) return; // our own cadence: one hop, then the next while the key stays down
                KEYS.held = e.key;
                navMove(e.key);
                return;
            }
            if (e.key === "[" || e.key === "]") {
                jumpWp(e.key === "]" ? 1 : -1);
                return;
            }
            if (e.key === "m") {
                toggleSound();
                return;
            }
            if (e.key === "c") {
                stepSkin();
                return;
            }
            const idx = ["1", "2", "3", "4"].indexOf(e.key);
            if (idx >= 0) travel(["home", "projects", "blog", "about"][idx]);
        },
        true,
    );
    window.addEventListener(
        "keyup",
        (e) => {
            if (e.key === KEYS.held) KEYS.held = null;
            if ((e.key === "Enter" || e.key === " ") && KEYS.fog) {
                const id = KEYS.fog;
                KEYS.fog = null;
                e.preventDefault();
                // the same rule as the pointer: a short press knocks (or, on a scanned slab, re-opens its sheet); a hold was a scan
                const r = HOLD.id === id ? holdRelease() : HOLD.last;
                if (KEYS.fogTap === id || !(r.id === id && (r.done || r.p >= 0.22))) slabTap(id);
                KEYS.fogTap = null;
            }
        },
        true,
    );

    /* ---------------- reading gauge ---------------- */
    let wps = [];
    const WP = { pin: -1 }; // the waypoint that was asked for by name: it stays lit until the reader scrolls for themselves
    ["wheel", "pointerdown", "keydown"].forEach((ev) =>
        window.addEventListener(
            ev,
            () => {
                if (WP.pin >= 0) {
                    WP.pin = -1;
                    later(onScroll, 0);
                }
            },
            { capture: true, passive: true },
        ),
    );
    function buildGauge() {
        const g = $("#gauge");
        $$(".wp", g).forEach((b) => b.remove());
        $$("#pane .rbar .wps").forEach((b) => {
            b.textContent = "";
        });
        wps = [];
        if (VIEWS[state.view].mode !== "read") return;
        const art = $(`#pane > [data-view="${state.view}"]`),
            bar = narrow() ? $(".rbar .wps", art) : null;
        const max = pane.scrollHeight - pane.clientHeight,
            scroll = max > 4,
            ch = Math.max(1, pane.clientHeight),
            off = bar ? 62 : 36;
        WP.pin = -1;
        const list = [{ label: state.view !== "post001" ? "README.md" : "001.md", top: 0 }];
        $$("[data-wp]", art).forEach((m) => list.push({ label: m.dataset.wp, top: m.offsetTop - off }));
        // A waypoint is lit from the moment its marker crosses the reading line. Through most of a file that line is the top of
        // the pane. Over the last screenful it slides to the foot, so a section too close to the end to ever reach the top (the
        // update, 2025-05-19) still has a stretch of the scroll that is its own. The last stop is the end itself.
        const k = (ch - off) / ch,
            cross = (top) => (top <= max - ch ? top : clamp((top + (max - ch) * k) / (1 + k), 0, max));
        list.forEach((w, i) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "wp";
            b.textContent = w.label;
            w.f = scroll ? Math.min(1, w.top / max) : i / (list.length - 1);
            if (i === list.length - 1) w.f = 1;
            w.at = !i ? 0 : i === list.length - 1 ? max - 1 : cross(w.top);
            b.addEventListener("click", () => {
                WP.pin = i;
                pane.scrollTo({ top: Math.min(w.top, pane.scrollHeight - pane.clientHeight), behavior: calm() ? "auto" : "smooth" });
                onScroll();
            });
            (bar || g).append(b);
            w.el = b;
            wps.push(w);
        });
        if (bar) {
            onScroll();
            return;
        } // the bar needs no placing: its stops sit in a row
        const TH = g.clientHeight || 1;
        let lim = Infinity;
        const gap = root.classList.contains("fat") ? 44 : 24; // a finger's stops are 44px boxes: they are set that far apart so none lies on the next
        for (let i = wps.length - 1; i >= 0; i--) {
            const y = Math.min(wps[i].f * TH, lim);
            wps[i].y = y;
            wps[i].el.style.top = y + "px";
            lim = y - gap;
        }
        $("#gpos").style.display = scroll ? "" : "none";
        g.style.visibility = scroll ? "" : "hidden"; // a file that fits on screen needs no depth gauge
        onScroll();
    }
    function onScroll() {
        if (!wps.length) return;
        const max = pane.scrollHeight - pane.clientHeight,
            f = max > 4 ? Math.max(0, Math.min(1, pane.scrollTop / max)) : 0;
        let on = 0;
        if (max > 4)
            wps.forEach((w, i) => {
                if (pane.scrollTop >= w.at - 1) on = i;
            });
        if (WP.pin >= 0 && wps[WP.pin]) on = WP.pin;
        if (narrow()) {
            const p = $(`#pane > [data-view="${state.view}"] .rbar .pct`);
            if (p) p.textContent = (max > 4 ? Math.round(f * 100) : 100) + "%";
            wps.forEach((w, i) => w.el.classList.toggle("on", i === on));
            return;
        }
        const TH = $("#gauge").clientHeight || 1,
            pct = $("#gpct");
        $("#gpos").style.top = f * 100 + "%";
        pct.style.top = f * 100 + "%";
        pct.textContent = Math.round(f * 100) + "%";
        pct.style.display = max > 4 && !wps.some((w) => Math.abs(w.y - f * TH) < 16) ? "block" : "none";
        wps.forEach((w, i) => w.el.classList.toggle("on", (max > 4 || WP.pin >= 0) && i === on));
    }
    // Where the reader is, kept as a place in the text and not a number of pixels: the first block showing at the top of the
    // pane and how far through it the edge has got. A rotation re-breaks every line; this is what is put back afterwards.
    const ANCH = { el: null, f: 0, off: 0, view: null, t: 0, hold: 0 };
    const anchorTop = () => pane.getBoundingClientRect().top + (narrow() && VIEWS[state.view].mode === "read" ? 46 : 0);
    function anchorSave() {
        if (clock() < ANCH.hold) return; // a scroll the reflow itself caused is not the reader's
        const sec = $(`#pane > [data-view="${state.view}"]`),
            top = anchorTop();
        ANCH.el = null;
        ANCH.view = state.view;
        if (!sec || pane.scrollTop < 2) return;
        for (const el of $$(".reading > *, .dash > li, .row, .marker, .ph, .ptitlerow, .thead-row, p, h2, h3", sec)) {
            const r = el.getBoundingClientRect();
            if (!r.height || r.bottom <= top + 1) continue;
            ANCH.el = el;
            ANCH.f = r.top < top ? (top - r.top) / r.height : 0;
            ANCH.off = r.top < top ? 0 : r.top - top;
            return;
        }
    }
    function anchorRestore() {
        const el = ANCH.el;
        ANCH.hold = clock() + 400;
        if (!el || ANCH.view !== state.view || !el.offsetParent) return;
        const r = el.getBoundingClientRect(),
            dd = r.top + ANCH.f * r.height - ANCH.off - anchorTop();
        if (Math.abs(dd) > 1) pane.scrollTop += dd;
    }
    pane.addEventListener(
        "scroll",
        () => {
            clearTimeout(ANCH.t);
            ANCH.t = later(anchorSave, 120);
        },
        { passive: true },
    );
    pane.addEventListener("scroll", onScroll, { passive: true });
    function jumpWp(d) {
        if (!wps.length) return;
        const max = pane.scrollHeight - pane.clientHeight;
        if (max < 4) return;
        // the stops are the places the pane can actually scroll to: two waypoints that both clamp to the end are one stop
        const stops = Array.from(new Set(wps.map((w) => Math.max(0, Math.min(R(w.top), R(max)))))).sort((p, q) => p - q),
            y = pane.scrollTop;
        const t =
            d > 0
                ? stops.find((v) => v > y + 2)
                : stops
                      .slice()
                      .reverse()
                      .find((v) => v < y - 2);
        if (t === undefined) {
            SFX.play("tick");
            return;
        }
        pane.scrollTo({ top: t, behavior: calm() ? "auto" : "smooth" });
        SFX.play("move");
    }
    // the gauge sits beside the scroller, not inside it: hand its wheel to the pane so the article scrolls from there too
    $("#gauge").addEventListener(
        "wheel",
        (e) => {
            if (e.ctrlKey) return;
            pane.scrollTop += e.deltaMode === 1 ? e.deltaY * 26 : e.deltaY;
        },
        { passive: true },
    );

    /* ---------------- clock + uptime: digits tick over ---------------- */
    const p2 = (n) => String(n).padStart(2, "0");
    function uptime(now) {
        const s = Math.max(0, Math.floor((now - since) / 1000));
        return `${Math.floor(s / 86400)}d ${p2(Math.floor((s % 86400) / 3600))}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}`;
    }
    // perf: the clock does not tick while the tab is hidden. When the tab is back the digits are cut to the right time without
    // a roll, which is how they were set while it was hidden before, and the next tick rolls as usual.
    function tick() {
        if (document.hidden) return;
        const d = new Date();
        setDigits($("#clock"), `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`);
        setDigits($("#uptime"), uptime(d));
    }
    tick();
    setInterval(tick, 1000);
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) return;
        DIG.cut = true;
        tick();
        DIG.cut = false;
    });
    $("#year").textContent = $("#tyear").textContent = new Date().getFullYear();
    // slow ambient step: the fog's static re-rolls and its outline marches under a probe. Nothing on reading views.
    setInterval(() => {
        if (document.hidden || calm() || app.dataset.mode !== "map" || state.tw || !FOG.box) return;
        const was = FOG.seed;
        FOG.seed++;
        if (!loop.jobs.has(fogJob)) fogTwinkle(was);
    }, 420); // perf: was fogDraw(), see fogTwinkle

    /* ---------------- terminal: the same interpreter, now the HUD's command line ---------------- */
    const sb = $("#scrollback"),
        ghost = $("#ghost");
    const hist = [];
    let hi = -1,
        batch = 0;
    // the scrollback stays on its newest line through a resize, a rotation or a change of frame, unless the reader has scrolled up
    // The scrollback stays on its last line through a change of frame. Whether it is pinned is only ever learnt from a scroll
    // in a box that has not just changed size: a reflow moves the offset by itself (the browser's scroll anchoring) and that
    // is not the reader scrolling away.
    const SBP = { pin: true, w: 0, h: 0 };
    sb.addEventListener(
        "scroll",
        () => {
            if (sb.clientHeight && sb.clientHeight === SBP.h && sb.clientWidth === SBP.w)
                SBP.pin = sb.scrollHeight - sb.clientHeight - sb.scrollTop < 8;
        },
        { passive: true },
    );
    if (window.ResizeObserver)
        new ResizeObserver(() => {
            SBP.w = sb.clientWidth;
            SBP.h = sb.clientHeight;
            if (SBP.pin && SBP.h) sb.scrollTop = sb.scrollHeight;
        }).observe(sb);
    function print(s, tone) {
        const d = document.createElement("div");
        d.className = "l-" + (tone || "text") + " new";
        d.style.setProperty("--i", batch++);
        d.textContent = s === "" ? " " : s;
        sb.append(d);
        while (sb.children.length > 300) sb.firstChild.remove();
        sb.scrollTop = sb.scrollHeight;
    }
    // a name and what it means: one padded line, as a shell prints it, set with a hanging indent so a meaning too long for the
    // line (a phone, a narrow window) wraps under its own start and never under the name
    function printKV(k, v, pad, kw) {
        if (!v) {
            print(k);
            return;
        }
        const w = narrow() ? kw : pad,
            d = document.createElement("div");
        d.className = "l-text new kv";
        d.style.setProperty("--i", batch++);
        d.style.setProperty("--kw", w + "ch");
        d.textContent = k.padEnd(w) + (narrow() ? v.replace(/\|/g, "|\u200b") : v); // a|b|c may break after a bar where the line is short
        sb.append(d);
        while (sb.children.length > 300) sb.firstChild.remove();
        sb.scrollTop = sb.scrollHeight;
    }
    // what ls lists is a row of keys where a finger is the pointer (and in the split frames): each name runs its own command
    function printToks(toks, rest) {
        const dv = document.createElement("div");
        dv.className = "l-text new toks";
        dv.style.setProperty("--i", batch++);
        toks.forEach(([label, c]) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "tok";
            b.dataset.cmd = c;
            b.textContent = label;
            dv.append(b);
        });
        if (rest) {
            const s = document.createElement("span");
            s.className = "rest";
            s.textContent = rest;
            dv.append(s);
        }
        sb.append(dv);
        while (sb.children.length > 300) sb.firstChild.remove();
        sb.scrollTop = sb.scrollHeight;
    }
    function lsLine(l, dir) {
        if (!(root.classList.contains("fat") || LAST.touch)) {
            print(l);
            return;
        }
        const cmdOf = (w) => (dir === "about" ? "cat " : "cd ") + norm(w),
            m = l.match(/^(\S+)(\s+)([\s\S]*)$/);
        if (!dir || dir === "home" || dir === "about")
            printToks(
                l
                    .trim()
                    .split(/\s+/)
                    .map((w) => [w, cmdOf(w)]),
                "",
            );
        else if (m) printToks([[m[1], cmdOf(m[1])]], m[2].length > 1 ? " " + m[3] : m[3]);
        else printToks([[l.trim(), cmdOf(l.trim())]], "");
    }
    function welcome() {
        if (!sb.children.length) print("zhu-bolin.github.io shell: type help to see what this thing can do.", "dim");
    }
    const TERM = { back: null, via: "", quiet: false };
    function openTerm() {
        welcome();
        if (!app.classList.contains("term-open")) {
            SFX.play("tx");
            const ae = document.activeElement;
            TERM.back = ae && ae !== document.body && ae !== cmd && ae !== pane ? ae : null;
            TERM.via = C.via;
        }
        // for a finger in the stack with the map under the page, the drawer, the quick commands and the line are one piece: the
        // map folds out from between them, as it does for the keyboard, and comes back when the drawer goes
        if (!app.classList.contains("term-open") && LAST.touch && app.dataset.split === "stack" && app.dataset.pos === "bottom")
            FRAME.term = true;
        app.classList.add("term-open");
        $("#termbtn").setAttribute("aria-expanded", "true");
        cmd.focus({ preventScroll: true });
        sb.scrollTop = sb.scrollHeight;
        if (FRAME.term) applyMapMode();
        later(() => {
            rehover();
            C.boxDirty = true; // and let the brackets go if they were leaning toward something the drawer now covers
            addJob(cursorJob);
        }, 280); // the drawer slid in under a pointer that did not move: re-read what is under it
    }
    function closeTerm(keep) {
        // keep: the line keeps the focus (and a phone its keyboard); only the drawer goes
        const was = app.classList.contains("term-open");
        app.classList.remove("term-open");
        $("#termbtn").setAttribute("aria-expanded", "false");
        // the focus goes back to whatever had it before the drawer opened (a node on the map, a row), or to nothing at all:
        // either way the arrows walk again straight away
        // The lock goes back with it only if the keyboard held the lock when the drawer opened. If the pointer did (or nothing
        // did), the focus is put back quietly and the pointer is read again where it rests: a hand resting on a slab gets its
        // brackets and its tag back.
        if (document.activeElement === cmd && keep !== true) {
            cmd.blur();
            const b = TERM.back;
            if (b && b.isConnected && b.offsetParent !== null && input === "key") {
                TERM.quiet = TERM.via !== "key";
                b.focus({ preventScroll: true });
                TERM.quiet = false;
            }
        }
        if (keep !== true) TERM.back = null;
        termPeek(null);
        if (FRAME.term) {
            FRAME.term = false;
            applyMapMode();
        }
        if (was) later(rehover, 280);
    }
    // a command typed in the split frames' drawer changed the page under it: the drawer steps aside. With the on-screen keyboard
    // up it stays (there is nothing else to see) and goes when the keyboard does.
    function stepAside() {
        if (!KB.on && app.classList.contains("term-open")) closeTerm(document.activeElement === cmd);
    }
    // one line of answer above the prompt, so a tap can be replied to without opening the drawer (the split frames only)
    // While the map is showing the line is the map window's own top row (the readout's row, on the seam), so it never lies on
    // a row of the page. With the map folded it sits over the foot of the pane.
    const sayEl = $("#say"),
        SAY = { t: 0, hint: 0 };
    const sayHome = () => (narrow() && app.dataset.map === "full" ? stage : panewrap);
    function say(text, ms, isHint) {
        if (!narrow()) return;
        const home = sayHome();
        if (sayEl.parentNode !== home) home.append(sayEl);
        sayEl.textContent = text;
        sayEl.classList.add("on");
        SAY.hint = isHint ? clock() : 0;
        if (!calm()) restart(sayEl, "in");
        clearTimeout(SAY.t);
        SAY.t = later(sayOff, ms || 2600);
        sayFit();
    }
    function sayFit() {
        let on = sayEl.classList.contains("on") && sayEl.parentNode === stage;
        // the squeezed figure shares its top row with the labels of the two files: an answer that would touch one of them is
        // said at the foot of the page instead, on the seam
        if (on && state.cur && state.cur.cz && state.cur.cz.sqz) {
            const s = sayEl.getBoundingClientRect();
            if (
                ["whoami", "history"].some((id) => {
                    const l = $(".lbl", els[id]).getBoundingClientRect();
                    return l.width > 0 && s.left < l.right + 12 && s.right > l.left - 12 && s.top < l.bottom && s.bottom > l.top;
                })
            ) {
                panewrap.append(sayEl);
                on = false;
            }
        }
        stage.classList.toggle(
            "saywide",
            on &&
                ((a, b) => a.right > b.left - 6 && a.left < b.right + 6)(
                    sayEl.getBoundingClientRect(),
                    $("#readout dl").getBoundingClientRect(),
                ),
        );
    }
    function sayOff() {
        clearTimeout(SAY.t);
        sayEl.classList.remove("on", "in");
        SAY.hint = 0;
        stage.classList.remove("saywide");
    }
    // the map folded or came back: an answer goes where the frame now has a line for it. The hint goes out with the map, and if
    // it had barely been shown it is owed again.
    function sayMove() {
        if (!sayEl.classList.contains("on")) return;
        if (SAY.hint && app.dataset.map !== "full") {
            if (clock() - SAY.hint < 1600) store.set("bz-hint", "");
            sayOff();
            return;
        }
        const home = sayHome();
        if (sayEl.parentNode !== home) home.append(sayEl);
        sayFit();
    }
    // the two verbs, said once per visit to whoever arrives with a finger, and only while the map they are about is on screen
    let hintT = 0;
    function hint() {
        if (
            !LAST.touch ||
            store.get("bz-hint") === "1" ||
            scanned.size ||
            state.secret ||
            !narrow() ||
            !onMap() ||
            VIEWS[state.view].mode !== "map" ||
            app.classList.contains("title") ||
            app.classList.contains("booting") ||
            app.classList.contains("term-open") ||
            sayEl.classList.contains("on") ||
            HOLD.id
        )
            return;
        store.set("bz-hint", "1");
        say("tap: walk · hold: scan", 4200, true);
    }
    function hintSoon(ms) {
        clearTimeout(hintT);
        hintT = later(hint, ms || 600);
    }
    $("#termbtn").addEventListener("click", () => (app.classList.contains("term-open") ? closeTerm() : openTerm()));
    $("#termclose").addEventListener("click", closeTerm);
    // a click or `/` opens the drawer. Tabbing into the line does not: the drawer comes up with the first character typed, so
    // a keyboard passing through on its way to the footer never has half the page covered
    cmd.addEventListener("focus", () => {
        if (!app.classList.contains("term-open") && input !== "key") openTerm();
    });
    $("#terminal-drawer").addEventListener("click", (e) => {
        const tok = e.target.closest ? e.target.closest(".tok") : null;
        if (tok) {
            run(tok.dataset.cmd);
            return;
        }
        if (LAST.touch) return; // a finger reading the scrollback is not asking for the keyboard
        if (!String(window.getSelection())) cmd.focus({ preventScroll: true });
    });
    let ghostT = 0;
    const consoleEl = $("#console");
    // The ghost on the console line has two hands. Pending (dim, hollow caret): what the locked target would run, typed when it is
    // acquired and wiped when it is let go. Entered (bright, solid caret): what a click or a key just ran. Neither ever shows while
    // the input has the focus or holds text: the line belongs to whoever is typing.
    const GH = { want: "", shown: "", run: false };
    function ghostOff() {
        clearTimeout(ghostT);
        GH.run = false;
        GH.shown = "";
        ghost._dec = 0;
        ghost.classList.remove("on", "pend", "typed", "run");
        ghost.textContent = "";
        consoleEl.classList.remove("ghosting");
    }
    function pendSet(text) {
        GH.want = text;
        if (GH.run) return; // a command is being entered: the pending one waits its turn
        if (document.activeElement === cmd || cmd.value || LAST.touch) text = ""; // a finger's pending command is on its tag
        if (text === GH.shown) return;
        ghostOff();
        if (!text) return;
        GH.shown = text;
        consoleEl.classList.add("ghosting");
        ghost.classList.add("on", "pend");
        decode(ghost, text, Math.min(180, text.length * 14), "type", () => ghost.classList.add("typed")); // reduced motion: a cut
    }
    // what a click or a key just did, written to the scrollback and typed into the prompt. Returns true when it is being typed;
    // `after` then runs when the last character lands (the prompt keeps the old path until the command has been typed).
    function echo(text, out, from, after) {
        out = Array.isArray(out) ? out : [out];
        batch = 0;
        welcome();
        print(`bolin@chi:${from}$ ${text}`, "dim");
        out.forEach((l) => print(l, "dim"));
        if (narrow() && !app.classList.contains("term-open") && out.length === 1 && !/^[~/]/.test(out[0])) say(out[0]); // an answer that is not a place: the line above the prompt carries it
        if (calm() || document.activeElement === cmd || cmd.value || LAST.touch) {
            ghostOff();
            pendSync();
            return false;
        }
        const typed = GH.shown === text && !GH.run && ghost.classList.contains("typed"); // already there as the pending command: enter it as it stands
        ghostOff();
        GH.run = true;
        GH.shown = text;
        consoleEl.classList.add("ghosting");
        ghost.classList.add("on", "run");
        const land = () => {
            ghost.textContent = text + "\u2588";
            if (after) after();
            ghostT = later(() => {
                ghostOff();
                pendSync();
            }, 280);
        };
        if (typed) land();
        else decode(ghost, text, Math.min(320, text.length * 30), "type", land);
        return true;
    }
    cmd.addEventListener("focus", ghostOff);
    cmd.addEventListener("blur", () => later(pendSync, 0));
    const NAMES = ["model","fraud","resume","scan",
        "help",
        "ls",
        "cd",
        "cat",
        "open",
        "whoami",
        "status",
        "uptime",
        "neofetch",
        "contact",
        "pwd",
        "date",
        "echo",
        "clear",
        "exit",
        "sound",
        "cursor",
        "jobs",
        "fg",
        "tour",
    ];
    // an argument is taken by its last name, so every path the interface itself prints is one the shell accepts:
    // ~/blog/001, ~/blog/001.md, ~/projects/sentiment/README.md, /etc/motd, ~/about/whoami, projects/
    const norm = (a) => {
        const seg = (a || "")
            .trim()
            .toLowerCase()
            .split("/")
            .filter((p) => p && p !== "~" && p !== ".")
            .map((p) => (p.endsWith(".md") ? p.slice(0, -3) : p));
        if (seg.length > 1 && seg[seg.length - 1] === "readme") seg.pop();
        const key=seg.at(-1)||"";return key==="nlp"?"sentiment":key==="risk"?"fraud":key;
    };
    // what tab may complete after each command: the same names the map shows
    const ARGS = own({scan:["s","w"],model:["fin","dis","gpt","one","tun","jsn"],fraud:["90","95","99"],
        cd: ["home", "projects", "blog", "about", "sentiment", "fraud", "001", "..", "-"],
        open: ["home", "projects", "blog", "about", "sentiment", "fraud", "001"],
        cat: ["motd", "/etc/motd", "whoami", "history", "sentiment", "fraud", "001", "a", "s", "w"],
        ls: ["projects", "blog", "about", "sentiment", "fraud"],
        sound: ["on", "off"],
        cursor: SKINS.concat("os"),
    });
    function bad() {
        SFX.play("deny");
        if (!calm()) restart($("#console"), "bad");
    }
    function exec(raw) {
        raw = raw.trim();
        if (!raw) return;
        batch = 0;
        const path = VIEWS[state.view].path;
        print(`bolin@chi:${path}$ ${raw}`, "dim");
        const parts = raw.split(/\s+/),
            name = parts[0].toLowerCase(),
            rawArg = parts.slice(1).find((p) => !/^-[a-z]+$/i.test(p)) || "",
            arg = norm(rawArg),
            now = new Date(); // flags (ls -la) are let through
        const up = uptime(now);
        switch (name) {
            case "scan": {
                if (!FOGIDS.includes(arg)) {
                    print("scan s · retry log    scan w · coverage log");
                    break;
                }
                scanDone(arg, true);
                print(NODES[arg].quote, "bright");
                point(nodeEls([arg]));
                termPeek([arg]);
                break;
            }
            case "model": case "fraud": { const selected=window.experimentCommand(name,rawArg,raw); if (!selected){ print("Try model fin, model tun, model jsn, or fraud 95 separate");break; } print("Opened "+selected+" · Esc closes shell");if(selected!==state.view){state.fromTerm=true; travel(selected);}else pane.scrollTo({top:0});break; }
            case "resume":print("Bolin-Zhu-Resume.pdf · select resume in the footer");point(nodeEls(["resume"]));break;
            case "help":
                [
                    ["help", "this list"],["scan s · scan w", "reveal the project notes"],["model fin", "compare fin · dis · gpt · one · tun · jsn"],["fraud 95 separate", "90 · 95 · 99, shared or separate"],["resume", "find résumé"],
                    ["ls [dir]", "list ~ · projects · blog · about"],
                    ["cd <dir>", "go to home · projects · blog · about · sentiment · fraud · 001"],
                    ["cd -", "back where you were"],
                    ["cat <file>", "read motd · whoami · history · sentiment · fraud · 001"],
                    ["status · uptime", "portfolio session"],
                    ["neofetch", "system summary"],
                    ["contact", "where to reach me"],
                    ["sound · cursor", "interface: on|off · " + SKINS.concat("os").join("|")],
                    ["jobs · fg", "the stopped title · bring it back"],
                    ["tour", "watch a run"],
                    ["pwd · date · echo · clear · exit", ""],
                ].forEach(([k, v]) => printKV(k, v, 18, 16));
                break;
            case "ls": {
                // the roads to what was listed pulse. With no argument it lists where the prompt says you are.
                const here = { projects: "projects", blog: "blog", about: "about", sentiment: "sentiment", fraud: "a", post001: "001" }[state.view] || "",
                    par = here && NODES[here] && NODES[here].parent !== "hub" ? NODES[here].parent : ""; // `ls ..` lists the place `cd ..` goes to
                const dir = rawArg === ".." || rawArg === "../" ? par : rawArg && rawArg !== "." && rawArg !== "./" ? arg : here;
                if (DIRS[dir]) {
                    const ids = dir && dir !== "home" ? KIDS[dir] : KIDS.hub.filter((id) => NODES[id].view);
                    DIRS[dir].forEach((l) => lsLine(l, dir));
                    pulseRoads(ids);
                    termPeek(ids);
                } else if (shut(dir)) {
                    print(`ls: permission denied: ${NODES[dir].path}`, "dim");
                    deny(dir, true);
                    if (!calm()) restart($("#console"), "bad");
                } // a shut slab answers ls the way it answers cd and cat
                else if (closedKind(dir) || dir === "sentiment" || dir === "a" || dir === "fraud" || dir === "001") {
                    print(
                        dir !== "001" && !closedKind(dir) ? "README.md"
                            : dir === "001"
                              ? "001.md"
                              : DIRS.projects.find((l) => l.toLowerCase().startsWith(dir + "/")),
                    );
                    pulseRoads([dir==="fraud"?"a":dir]);
                    termPeek([dir==="fraud"?"a":dir]);
                } // a project is its own line of the listing, a file its own name
                else {
                    print(`ls: cannot access ${rawArg}: no such directory`, "dim");
                    bad();
                }
                break;
            }
            case "cd":
            case "open": {
                if (rawArg === "-") {
                    // the place before this one, like any shell: twice in a row comes back
                    if (name !== "cd" || !state.prev || !VIEWS[state.prev]) {
                        print("cd: OLDPWD not set", "dim");
                        bad();
                        break;
                    }
                    print(VIEWS[state.prev].path, "dim");
                    state.fromTerm = true;
                    travel(state.prev);
                    break;
                }
                // cd .. is one step up from where the page is, the same step esc takes (esc is labelled `cd ..`)
                const up1 = NODES[VIEWS[state.view].node].parent;
                const v = rawArg === ".." || rawArg === "../" ? (up1 ? NODES[up1].view : "home") : CD[arg];
                if (!v) {
                    print(`${name}: no such file or directory: ${rawArg}`, "dim");
                    bad();
                    break;
                }
                if (shut(arg)) {
                    // the same answer as a knock on the slab, and like a knock it moves nothing
                    print(`${name}: permission denied: ${NODES[arg].path}`, "dim");
                    deny(arg, true);
                    if (!calm()) restart($("#console"), "bad");
                    break;
                }
                print(VIEWS[v].path, "dim");
                if (v !== state.view) {
                    state.fromTerm = true;
                    travel(v);
                }
                break;
            }
            case "cat":
                if (closedKind(arg)) {
                    // a slab reads like a file once it has been scanned (or where there is no fog at all)
                    if (shut(arg)) {
                        print(`cat: permission denied: ${NODES[arg].path}`, "dim");
                        deny(arg, true);
                        if (!calm()) restart($("#console"), "bad");
                        break;
                    }
                    print(NODES[arg].note);
                    if (NODES[arg].quote) print(NODES[arg].quote);
                    point(nodeEls([arg==="fraud"?"a":arg]));
                    termPeek([arg]);
                    break;
                }
                if (FILES[arg]) {
                    FILES[arg].forEach((l) =>
                        print(l, l.startsWith("# ") ? "bright" : l.startsWith("## ") || l.startsWith("…") ? "dim" : "text"),
                    );
                    point(arg === "motd" ? $$(".motd") : nodeEls([arg==="fraud"?"a":arg]));
                    termPeek(arg === "motd" ? ["hub"] : [arg==="fraud"?"a":arg]);
                } else {
                    print(`cat: ${rawArg}: no such file`, "dim");
                    bad();
                }
                break;
            case "whoami":
                print("Hey, I’m Bolin Zhu. I work on machine learning and data engineering.");
                point([monitor]);
                if (!calm()) restart(monitor, "hit");
                break;
            case "status":
                [
                    ["user", "Bolin Zhu"],
                    ["uptime", up],
                    ["base", "Chicago, IL"],
                    ["focus", "model evaluation"],
                    ["degree", "BS Data Science"],
                    ["projects", "2 selected"],
                    ["posts", "1"],
                ].forEach(([k, v]) => printKV(k, v, 10, 10));
                point(nodeEls(["sentiment"]).concat($(".hud-status")));
                termPeek(["sentiment"]);
                break;
            case "uptime":
                print(`session ${up}`);
                point(nodeEls(["sentiment"]).concat($(".hud-status")));
                termPeek(["sentiment"]);
                break;
            case "neofetch":
                print("bolin@chi", "bright");
                print("-----------", "dim");
                [
                    ["Name:", "Bolin Zhu"],
                    ["Based in:", "Chicago, IL"],
                    ["Focus:", "ML evaluation"],
                    ["Stack:", "Python, SQL, PyTorch"],
                    ["Degree:", "BS Data Science"],
                    ["Uptime:", up],
                    ["Shell:", "zhu-bolin.github.io"],
                    ["Theme:", "violet phosphor"],
                ].forEach(([k, v]) => printKV(k, v, 10, 10));
                point(nodeEls(["sentiment"]));
                termPeek(["sentiment"]);
                break;
            case "contact":
                ["bolinzhu701@gmail.com", "linkedin.com/in/bolin-zhu", "github.com/zhu-bolin", "Bolin-Zhu-Resume.pdf"].forEach(
                    (l) => print(l),
                );
                visitContact(true);
                break; // the exits answer
            case "pwd":
                print(path);
                point(nodeEls([state.at]));
                termPeek([state.at]);
                break;
            case "date":
                print(
                    `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${p2(now.getHours())}:${p2(now.getMinutes())}:${p2(now.getSeconds())}`,
                );
                break;
            case "echo":
                print(parts.slice(1).join(" "));
                break;
            case "clear":
                sb.textContent = "";
                break;
            case "exit":
                closeTerm();
                break;
            case "sound":
                print("sound: " + (setSound(arg ? arg === "on" : !SFX.on) ? "on" : "off"));
                point([$("#sndbtn")]);
                break;
            case "cursor": {
                // no argument steps to the next skin; a name picks one; hud|on and off still work
                const k = !arg ? "" : arg === "hud" || arg === "on" ? SKINS[0] : arg === "off" ? "os" : arg;
                if (k && !skinKey(k)) {
                    print(`cursor: no such skin: ${rawArg}`, "dim");
                    print(SKINS.concat("os").join("  "), "dim");
                    bad();
                    break;
                }
                if (k) setSkin(k);
                else cycleSkin();
                print("cursor: " + (C.on ? C.skin : "os"));
                point([$("#curbtn")]);
                break;
            }
            case "jobs":
                if (!calm()) print(JOBLINE("Stopped"));
                break; // no title, no job: the same answer `fg` gives, the way a shell gives it
            case "fg": {
                // the title card is job 1, stopped when you pressed a key. This brings it back to the foreground.
                if (calm()) {
                    print("fg: no job control", "dim");
                    bad();
                    break;
                }
                print(JOB);
                closeTerm();
                BOOT.fg = true;
                const read = VIEWS[state.view].mode !== "map";
                if (read) {
                    state.fromTerm = true;
                    travel(VIEWS[state.view].section);
                } // the card lives on the map: step out of the file first
                later(runBoot, read ? 620 : 280);
                break;
            }
            case "tour":
                if (narrow()) {
                    print("tour: needs a wider screen", "dim");
                    bad();
                    break;
                }
                closeTerm();
                later(tour, 300);
                break;
            default:
                print(`command not found: ${parts[0]} · try help`, "dim");
                bad();
        }
    }
    function submit() {
        const v = cmd.value;
        cmd.value = "";
        if (v.trim()) {
            hist.push(v.trim());
            hi = -1;
            SFX.play("confirm");
            bezel(consoleEl);
            exec(v);
        }
    }
    // a command run by a key on screen (a quick command, a name in a listing): the same as typing it and pressing enter
    function run(text) {
        if (!text) return;
        cmd.value = "";
        hist.push(text);
        hi = -1;
        SFX.play("confirm");
        exec(text);
    }
    const QUICK = ["help", "ls", "cd ..", "cd -", "status", "contact", "sound", "clear"],
        chipsEl = $("#chips");
    chipsEl.innerHTML = QUICK.map(
        (c) =>
            (c === "clear"
                ? '<button type="button" data-recall="1" aria-label="Previous command"><span class="vis">\u2191</span></button>'
                : "") + `<button type="button" data-cmd="${c}"><span class="vis">${c}</span></button>`,
    ).join("");
    function chipsCue() {
        const m = chipsEl.scrollWidth - chipsEl.clientWidth;
        chipsEl.classList.toggle("more", m - chipsEl.scrollLeft > 6);
        chipsEl.classList.toggle("less", chipsEl.scrollLeft > 6);
    }
    chipsEl.addEventListener("scroll", chipsCue, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(chipsCue).observe(chipsEl);
    chipsEl.addEventListener("click", (e) => {
        const b = e.target.closest ? e.target.closest("button") : null;
        if (!b) return;
        if (b.dataset.recall) {
            if (!hist.length) {
                SFX.play("tick");
                return;
            }
            hi = hi < 0 ? hist.length - 1 : Math.max(0, hi - 1);
            cmd.value = hist[hi];
            return;
        }
        run(b.dataset.cmd);
    });
    // the keys on screen never take the focus from the line: a phone's keyboard stays where it was
    ["pointerdown", "mousedown"].forEach((ev) =>
        document.addEventListener(
            ev,
            (e) => {
                if (e.target.closest && e.target.closest(".chips, .tok, #runbtn")) e.preventDefault();
            },
            true,
        ),
    );
    $("#runbtn").addEventListener("click", () => {
        if (cmd.value.trim()) submit();
        else cmd.focus({ preventScroll: true });
    });
    cmd.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        if (e.key === "Enter") {
            e.preventDefault();
            submit();
        } else if (e.key === "Tab" && !e.shiftKey) {
            if (!cmd.value.trim()) return; // nothing to complete: Tab is Tab and moves on to the footer
            e.preventDefault();
            const v = cmd.value,
                sp = v.indexOf(" ");
            if (v && sp < 0) {
                const m = NAMES.find((n) => n.startsWith(v.toLowerCase()));
                if (m) {
                    cmd.value = m + " ";
                    SFX.play("tick");
                } else bad();
            } else if (sp > 0) {
                const name = v.slice(0, sp).toLowerCase(),
                    arg = v
                        .slice(sp + 1)
                        .trim()
                        .toLowerCase(),
                    list = ARGS[name] || [];
                const m = list.filter((n) => n.startsWith(arg));
                if (m.length === 1 || (m.length && arg)) {
                    cmd.value = name + " " + m[0];
                    SFX.play("tick");
                } else if (m.length > 1) {
                    batch = 0;
                    print(`bolin@chi:${VIEWS[state.view].path}$ ${v}`, "dim");
                    print(m.join("  "), "dim");
                    SFX.play("tick");
                } else bad();
            }
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (hist.length) {
                hi = hi < 0 ? hist.length - 1 : Math.max(0, hi - 1);
                cmd.value = hist[hi];
            }
        } else if (e.key === "ArrowDown") {
            e.preventDefault();
            if (hi >= 0) {
                hi++;
                if (hi >= hist.length) {
                    hi = -1;
                    cmd.value = "";
                } else cmd.value = hist[hi];
            }
        }
    });
    cmd.addEventListener("input", () => {
        hi = -1;
        SFX.play("key");
        if (GH.shown) ghostOff();
        if (!app.classList.contains("term-open")) openTerm();
    });

    /* ---------------- the map button: folds the map window to its strip and back (the split frames) ---------------- */
    $("#mapbtn").addEventListener("click", toggleMap);
    $("#stripbtn").addEventListener("click", toggleMap);
    /* ---------------- the on-screen keyboard: the frame follows the visual viewport so the prompt stays in view ---------------- */
    // Two ways a keyboard shows itself: the visual viewport shrinks inside the layout viewport (iOS, Chrome by default), or the
    // layout viewport itself shrinks while a finger has put the focus in the line (browsers that resize the page). Either one
    // is "keyboard up": the map folds to its strip, the drawer has the room, and when the keyboard goes the drawer goes with it.
    function vvSync() {
        const v = window.__vv || window.visualViewport,
            iw = window.innerWidth,
            ihh = window.innerHeight;
        if (iw !== KB.w) {
            KB.full = KB.on && KB.w && document.activeElement === cmd ? Math.max(ihh, KB.w - 60) : ihh;
            KB.w = iw;
        } // turned with the keyboard up: the old width, less the browser's bars, stands in for the new height
        else if (ihh > KB.full) KB.full = ihh; // the tallest this width has been
        const viaVisual = !!v && v.scale < 1.05 && ihh - v.height > 100;
        const viaLayout = !viaVisual && LAST.touch && document.activeElement === cmd && KB.full - ihh > 100;
        const kb = viaVisual || viaLayout,
            was = KB.on;
        KB.on = kb;
        KB.h = kb && viaVisual ? R(v.height) : ihh;
        root.classList.toggle("kb", kb);
        if (kb) {
            root.style.setProperty("--vvh", KB.h + "px");
            root.style.setProperty("--vvt", R(viaVisual ? v.offsetTop : 0) + "px");
        } else {
            root.style.removeProperty("--vvh");
            root.style.removeProperty("--vvt");
        }
        if (kb && !was) {
            KB.st = pane.scrollTop;
            KB.view = state.view;
        }
        return kb !== was ? (kb ? 1 : -1) : 0;
    }

    /* ---------------- title screen: a job in the foreground. A key stops it, the camera pulls back, and the map is the shell. ---------------- */
    // The card is `whoami`, job 1, running in the foreground: the portrait powers on, the name decodes, the motd types. Any key is
    // ^Z: the job stops and the shell (the map) is what is left. `jobs` lists it and `fg` brings it back.
    // Etiquette: once per session; never on a deep link, never with ?still=1, never under reduced motion; ?boot forces it (on a
    // map view). It never dismisses itself. The row under the prompt picks where the marker starts: arrows move the pick, 1-4 or
    // a click pick and start, any other key starts on the pick, which is home/ unless the arrows moved it.
    const BOOT = { timers: [], going: false, end: 0, swallow: false, pick: "home", hold: false, fg: false };
    const JOB = "whoami",
        JOBLINE = (st) => `[1]+  ${st}                 ${JOB}`,
        START = ["home", "projects", "blog", "about"];
    const HUBTXT = [
        ["#hubprompt", "$ whoami"],
        ["#hubtag", "ML · data engineering"],
        ["#motdprompt", "$ cat /etc/motd"],
        ["#hubmotd", "What did the average hide?"],
    ];
    const startBtns = $$("#startrow [data-start], #t-start [data-start]");
    // The same job on two cards. On the desk the camera pushes in on the portrait where it stands on the map. In the split frames
    // the map window is too small to push in on, so the job runs on a card of its own over the frame; a tap stops it.
    const DESKCARD = { name: () => els.hub, press: "#pressany", pressk: "#pressk", txt: HUBTXT };
    const TCARD = {
        name: () => $("#t-name"),
        press: "#t-press",
        pressk: "#t-pressk",
        txt: [
            ["#t-prompt", "$ whoami"],
            ["#t-tag", "ML · data engineering"],
            ["#t-motdp", "$ cat /etc/motd"],
            ["#t-motd", "What did the average hide?"],
        ],
    };
    BOOT.card = DESKCARD;
    $("#tmon").innerHTML = monitor.innerHTML;
    function paintPick(focus) {
        startBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.start === BOOT.pick)));
        if (focus) {
            const b = startBtns.find((x) => x.dataset.start === BOOT.pick && x.offsetParent !== null);
            if (b) b.focus({ preventScroll: true });
        } // focus takes the brackets, like any other target
    }
    function wantBoot() {
        if (calm() || Q.has("noboot") || VIEWS[state.view].mode !== "map") return false;
        if (Q.has("boot") || (DEMO === "tour" && !narrow())) return true;
        if (state.view !== "home") return false; // a deep link goes straight to its page
        return store.get("bz-boot") !== "1";
    }
    function runBoot() {
        if (calm() || !state.cur || VIEWS[state.view].mode !== "map") return;
        const card = (BOOT.card = narrow() ? TCARD : DESKCARD);
        $("#tcard").hidden = card !== TCARD;
        root.classList.toggle("tcardon", card === TCARD);
        letGo();
        if (app.classList.contains("term-open")) closeTerm();
        if (IDLE.on) attractStop();
        if (state.tw) finishTween(true);
        store.set("bz-boot", "1");
        BOOT.timers.forEach(clearTimeout);
        BOOT.timers = [];
        clearTimeout(BOOT.end);
        BOOT.going = false;
        const ae = document.activeElement;
        if (ae && ae !== document.body && ae.blur) ae.blur();
        if (C.tgt) release();
        select(null);
        setProbe(null);
        hideCallout();
        ghostOff();
        setCam({ k: 1, x: 0, y: 0 }, false);
        stage.scrollTop = 0;
        $$(".hub .tx-h, #pressany, #tcard .tx-h, #t-press").forEach((el) => el.classList.remove("on", "go"));
        BOOT.pick = VIEWS[state.view].section;
        paintPick(false);
        $(card.pressk).textContent = COARSE.matches ? "tap to start" : "press any key";
        $("#tjob").textContent = JOBLINE("Running");
        $("#tjob").classList.remove("stop");
        // push in on the title block wherever the portrait happens to be (map centre or rail corner): measure it at 1x,
        // then zoom about its own centre and carry that centre to the middle of the screen
        stage.style.setProperty("--tx", "0px");
        stage.style.setProperty("--ty", "0px");
        stage.style.setProperty("--tk", "1");
        app.classList.remove("booting");
        app.classList.add("title");
        const sr = stage.getBoundingClientRect(),
            hr = hubEl.getBoundingClientRect(),
            u = state.cur.u || 1;
        const bx0 = hr.left,
            bx1 = Math.max(hr.right, hr.left + 330 * u),
            by0 = hr.top - 34 * u,
            by1 = hr.bottom + 92 * u,
            bcx = (bx0 + bx1) / 2,
            bcy = (by0 + by1) / 2; // the block: prompt above, press-any-key and the start row below
        const tk =
            card === TCARD
                ? 1
                : Math.max(1, Math.min(1.6, (window.innerHeight - 150) / (by1 - by0), (window.innerWidth - 200) / (bx1 - bx0)));
        stage.style.setProperty("--ox", R(bcx - sr.left) + "px");
        stage.style.setProperty("--oy", R(bcy - sr.top) + "px");
        if (card !== TCARD) {
            stage.style.setProperty("--tx", R(window.innerWidth / 2 - bcx) + "px");
            stage.style.setProperty("--ty", R(window.innerHeight / 2 - bcy) + "px");
        }
        stage.style.setProperty("--tk", tk.toFixed(3));
        $$("#monitor .shutterTop, #monitor .shutterBottom, #tmon .shutterTop, #tmon .shutterBottom").forEach((s) => {
            s.style.animation = "none";
            void s.offsetWidth;
            s.style.animation = "";
        });
        const at = (ms, fn) => BOOT.timers.push(later(fn, ms));
        const show = (sel, text, mode, dur) => {
            const el = $(sel);
            el.classList.add("on");
            decode(el, text, dur, mode);
        };
        const T4 = card.txt,
            nm = card.name();
        at(350, () => {
            show(T4[0][0], "$ whoami", "type", 240);
            SFX.play("key");
        });
        at(750, () => {
            nm.classList.add("on");
            decode(nm, "bolin@chi", 460, "", () => {
                nm.innerHTML = NAME_HTML;
            });
            SFX.play("move");
        });
        at(1250, () => show(T4[1][0], "ML · data engineering", "", 260));
        at(1550, () => {
            show(T4[2][0], "$ cat /etc/motd", "type", 280);
            SFX.play("key");
        });
        at(1950, () => show(T4[3][0], "What did the average hide?", "type", 520));
        at(2600, () => {
            $(card.press).classList.add("on");
            SFX.play("tick");
        }); // and there it waits: no countdown, no auto-start
        C.boxDirty = true;
        addJob(cursorJob);
        rehover();
    }
    // jump to the end of the beat: every line in place, the prompt and the start row showing
    function titleReveal() {
        BOOT.timers.forEach(clearTimeout);
        BOOT.timers = [];
        const card = BOOT.card,
            nm = card.name();
        card.txt.forEach(([sel, text]) => {
            const el = $(sel);
            el._dec = 0;
            el.textContent = text;
            el.classList.add("on");
        });
        nm._dec = 0;
        nm.innerHTML = NAME_HTML;
        nm.classList.add("on");
        $(card.press).classList.add("on");
    }
    function titleKey(e) {
        if (BOOT.going) return;
        const k = e.key;
        if (k.startsWith("Arrow") || k === "Tab") {
            const dir = k === "ArrowLeft" || k === "ArrowUp" || (k === "Tab" && e.shiftKey) ? -1 : 1;
            titleReveal();
            input = "key";
            BOOT.pick = START[(START.indexOf(BOOT.pick) + dir + START.length) % START.length];
            paintPick(true);
            return;
        }
        if (k.length === 1 && k >= "1" && k <= "4") BOOT.pick = START[+k - 1];
        startGame();
    }
    // the place picked on the title: the marker is simply there when the map is drawn. No walk, no history entry of its own.
    function spawn(view) {
        BOOT.hold = true;
        state.first = true;
        histPut(view, true);
        go(view);
        BOOT.hold = false;
    }
    function startGame() {
        if (!app.classList.contains("title") || BOOT.going) return;
        BOOT.going = true;
        titleReveal();
        paintPick(false);
        const pick = VIEWS[BOOT.pick] ? BOOT.pick : "home",
            from = VIEWS[state.view].path;
        // ^Z: the job stops. The card says so for a beat, and the scrollback keeps the shell's side of it.
        $(BOOT.card.pressk).textContent = "^Z";
        $(BOOT.card.press).classList.add("on", "go");
        const tj = $("#tjob");
        tj.textContent = JOBLINE("Stopped");
        tj.classList.add("stop");
        SFX.play("confirm");
        batch = 0;
        welcome();
        if (!BOOT.fg) print(`bolin@chi:${from}$ ${JOB}`, "dim");
        print("^Z", "dim");
        print(JOBLINE("Stopped"), "dim");
        if (pick !== state.view) {
            print(`bolin@chi:${from}$ cd ${VIEWS[pick].cd}`, "dim");
            print(VIEWS[pick].path, "dim");
        }
        BOOT.fg = false;
        later(() => {
            BOOT.going = false;
            if (!app.classList.contains("title")) return;
            const ae = document.activeElement;
            if (ae && ae.dataset && ae.dataset.start) ae.blur();
            if (pick !== state.view) spawn(pick);
            app.classList.remove("title");
            app.classList.add("booting");
            SFX.play("boot");
            $("#tcard").hidden = true;
            root.classList.remove("tcardon");
            // the start row is gone: whatever was locked on it lets go now, and the pointer is read again where it rests
            if (C.tgt) release();
            C.kind = "idle";
            PRE.el = null;
            brkEl.classList.remove("pre");
            setCurState();
            C.boxDirty = true;
            addJob(cursorJob);
            rehover();
            later(() => {
                if (app.classList.contains("booting")) {
                    paneTx();
                    placeZone(true);
                }
            }, 320);
            BOOT.end = later(endBoot, 1300);
        }, 300);
    }
    function endBoot() {
        const was = app.classList.contains("booting") || app.classList.contains("title");
        if (app.classList.contains("title")) titleReveal();
        clearTimeout(BOOT.end);
        BOOT.timers.forEach(clearTimeout);
        BOOT.timers = [];
        BOOT.going = false;
        app.classList.remove("booting", "title");
        $("#pressany").classList.remove("on", "go");
        $("#t-press").classList.remove("on", "go");
        $("#tcard").hidden = true;
        root.classList.remove("tcardon");
        BOOT.card = DESKCARD;
        if (TOUR.tell) {
            TOUR.tell = false;
            later(() => say("tour: needs a wider screen", 4200), 400);
        } else if (was) hintSoon(400);
        // the map is drawn: now the camera may push in on the region the marker spawned in (or was in, after fg)
        if (was && state.cur && !state.tw) {
            setCam(camFor(state.cur, state.view), true);
            camFollow(nodeRect(state.at, state.cur), true);
            placeZone(false);
        }
        C.boxDirty = true;
        addJob(cursorJob);
        rehover();
        pendSync();
        IDLE.last = Date.now();
    }
    window.addEventListener(
        "wheel",
        () => {
            if (app.classList.contains("title")) startGame();
        },
        { passive: true },
    );

    /* ---------------- ?demo=tour: a scripted run with a fake pointer ---------------- */
    const TOUR = { on: false, id: 0 };
    function tourAbort() {
        if (!TOUR.on) return;
        releasePress();
        if (HOLD.id) holdRelease(); // a hold the tour was in the middle of is the tour's: it lets go here and the fog grows back
        TOUR.on = false;
        C.fake = false;
        $("#demotag").hidden = true;
        IDLE.last = Date.now();
        applyCursorMode();
        if (!C.on) {
            C.in = false;
            hover(null);
        }
        // what the tour scanned was the tour's: the slabs go back to how the visitor left them
        const snap = TOUR.snap;
        TOUR.snap = null;
        if (!snap) return;
        let undone = false;
        FOGIDS.forEach((id) => {
            if (scanned.has(id) && !snap.includes(id)) {
                undone = true;
                scanned.delete(id);
                SCAN[id] = 0;
                const g = FOG.g[id];
                if (g) {
                    g.lvl.fill(3);
                    g.flash = 0;
                }
                roads[id].classList.remove("seen");
            }
        });
        if (!undone) return;
        if (HOLD.id) holdRelease();
        setProbe(null);
        hideCallout();
        syncSlabs();
        showScanCount(false);
        kickFog();
        rehover();
        pendSync();
    }
    async function tour() {
        if (TOUR.on) return;
        if (narrow()) {
            if (app.classList.contains("title")) TOUR.tell = true;
            else say("tour: needs a wider screen", 4200);
            return;
        } // the script points at the desk's map; said once the title is out of the way
        if (IDLE.on) attractStop();
        TOUR.snap = Array.from(scanned);
        TOUR.on = true;
        const my = ++TOUR.id;
        C.fake = true;
        applyCursorMode();
        $("#demotag").textContent = LAST.touch ? "demo=tour · tap takes over" : "demo=tour · any key takes over";
        $("#demotag").hidden = false;
        const ok = () => TOUR.on && TOUR.id === my;
        const wait = (ms) => new Promise((res, rej) => later(() => (ok() ? res() : rej(0)), ms));
        // a node is aimed at by its label: the middle of its whole box can fall in the gap between the label and the line under it
        const mid = (el) => {
            const b = boxOf(el.classList.contains("node") ? $(".lbl", el) || el : el);
            return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
        };
        const glide = (to, ms) =>
            new Promise((res, rej) => {
                const x0 = C.x,
                    y0 = C.y,
                    t0 = clock();
                addJob((now) => {
                    if (!ok()) {
                        rej(0);
                        return false;
                    }
                    const t = Math.min(1, (now - t0) / ms),
                        e = easeWalk(t),
                        x = lerp(x0, to[0], e),
                        y = lerp(y0, to[1], e);
                    ptr(x, y, document.elementFromPoint(x, y));
                    if (t >= 1) {
                        res();
                        return false;
                    }
                    return true;
                });
            });
        const click = async () => {
            const t = document.elementFromPoint(C.x, C.y);
            pressAt(C.x, C.y, t);
            await wait(120);
            releasePress();
            const I = t && t.closest(SEL);
            if (I && I.matches('a[target="_blank"], a[href^="mailto:"]')) return;
            const fid = I ? fogIdOf(I) : null;
            if (fid && I.classList.contains("node")) {
                if (!wasHold(fid)) slabTap(fid);
                return;
            } // a scripted click has no pointer detail, so knock by hand
            (I || t).click();
        };
        const hold = async (ms) => {
            const t = document.elementFromPoint(C.x, C.y);
            pressAt(C.x, C.y, t);
            await wait(ms);
            releasePress();
        };
        const slab = (id, fx) => {
            const r = $(".note", els[id]).getBoundingClientRect();
            return [r.left + r.width * fx, r.top + r.height * 0.5];
        };
        const keys = async (list) => {
            for (const k of list) {
                input = "key";
                navMove(k);
                await wait(430);
            }
        };
        const type = async (s) => {
            for (const ch of s) {
                cmd.value += ch;
                SFX.play("key");
                await wait(60);
            }
            await wait(220);
            submit();
        };
        try {
            ptr(window.innerWidth * 0.5, window.innerHeight * 0.82, null);
            if (app.classList.contains("title")) {
                await wait(3300);
                await glide([window.innerWidth * 0.46, window.innerHeight * 0.74], 500);
                startGame();
                await wait(1900);
            }
            await glide(mid(els.projects), 700);
            await wait(650);
            await click();
            await wait(1000);
            if (state.cur.n.s.note && state.cur.n.s.show > 0.5) {
                // peek across a locked slab, then press and hold to scan it; a plain click on the next one is a knock
                await glide(slab("s", 0.12), 650);
                await glide(slab("s", 0.8), 900);
                await glide(slab("s", 0.45), 350);
                await wait(250);
                await hold(1750);
                await wait(1500);
                await glide(slab("w", 0.5), 450);
                await wait(350);
                await click();
                await wait(1100);
            }
            await glide(mid(els.sentiment), 550);
            await wait(550);
            await click();
            await wait(1400);
            pane.scrollTo({ top: 460, behavior: "smooth" });
            await wait(1300);
            await glide(mid(cmd), 700);
            await wait(250);
            pressAt(C.x, C.y, cmd);
            await wait(120);
            releasePress();
            cmd.focus({ preventScroll: true });
            await wait(500);
            await type("neofetch");
            await wait(1500);
            await type("cd blog");
            await wait(1500);
            closeTerm();
            cmd.blur();
            await wait(500);
            await glide(mid($('#pane [data-view="blog"] .row')), 700);
            await wait(600);
            if (state.cur.proj === "map") {
                // contact is a walk, not a page; then a few arrow keys to show the marker being steered
                await glide(mid(els.contact), 800);
                await wait(450);
                await click();
                await wait(1500);
                await glide([window.innerWidth * 0.3, window.innerHeight * 0.74], 500);
                await keys(["ArrowUp", "ArrowUp", "ArrowUp", "ArrowRight"]);
                await wait(500);
                if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
                input = "ptr";
            }
            await glide(mid(monitor), 800);
            await wait(450);
            await click();
            await wait(1200);
            await glide(mid($('#filters [data-f="proj"]')), 700);
            await wait(300);
            await click();
            await wait(1100);
            await glide(mid($('#filters [data-f="all"]')), 350);
            await click();
            await wait(900);
            await glide([window.innerWidth * 0.4, window.innerHeight * 0.6], 600);
            await wait(600);
        } catch (e) {
            if (e !== 0) throw e;
        }
        if (TOUR.id === my) tourAbort();
    }

    /* ---------------- start ---------------- */
    vvSync();
    frameSync();
    setUi();
    syncSlabs();
    markCleared();
    {
        const s0 = hstate();
        if (s0) HIST.i = s0.kc;
        else {
            try {
                history.replaceState({ kc: 0, v: parseView(), p: null }, "");
            } catch (e) {
                /* history is optional */
            }
        }
    }
    go(parseView());
    showScanCount(false);
    tick();
    applyCursorMode();
    setCursorScale();
    window.addEventListener("resize", setCursorScale);
    if (wantBoot()) runBoot();
    // A resize, a rotation, the keyboard coming or going. Walks finish, holds let go (frameSync), the view and the marker stay
    // where they are, and the reader's place in the text is put back after the lines have re-broken.
    const onResize = () => {
        const kbd = vvSync(),
            vw0 = FRAME.vw,
            flipped = frameSync();
        setUi();
        if (flipped) {
            if (TOUR.on) tourAbort();
            if (IDLE.on) attractStop();
            applyCursorMode();
        }
        if (kbd < 0) closeTerm(); // the keyboard went away: the drawer goes with it and the page is what is left
        if (layoutKey(state.view) !== lcache.key) {
            relayout();
            buildGauge();
        } else if (flipped || (narrow() && vw0 !== FRAME.vw)) buildGauge();
        if ((flipped || narrow()) && vw0 && vw0 !== FRAME.vw) anchorRestore();
        if (kbd < 0 && KB.view === state.view) pane.scrollTop = KB.st;
        if (kbd && app.classList.contains("term-open")) sb.scrollTop = sb.scrollHeight;
        if (!GH.run) syncPrompt(false); // the prompt is cut to what this width can carry
        if (narrow() && app.dataset.map === "strip") renderStrip(false); // and the strip's crumbs to what its length can carry
        // the title is on the wrong card for this frame: it moves to the right one as it stands. The beat is not played again:
        // every line is in place, the prompt and the start row are showing, and the pick is the one already made.
        if (flipped && app.classList.contains("title")) {
            const pick = BOOT.pick;
            runBoot();
            titleReveal();
            BOOT.pick = pick;
            paintPick(false);
        }
    };
    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", onResize);
        window.visualViewport.addEventListener("scroll", onResize);
    }
    window.addEventListener("orientationchange", () => later(onResize, 120));
    if (window.ResizeObserver)
        new ResizeObserver(() => {
            if (!app.classList.contains("anim")) onResize();
        }).observe(stage); // while the map window folds the stage changes on every frame: one look when it has landed (applyMapMode) is enough
    window.addEventListener("resize", onResize);
    if (document.fonts && document.fonts.ready)
        document.fonts.ready.then(() => {
            relayout();
            buildGauge();
        });
    window.addEventListener("load", () => {
        buildGauge();
    });
    // a pointer swap also swaps map and rail
    if (FINE.addEventListener) {
        FINE.addEventListener("change", () => {
            frameSync();
            applyCursorMode();
            relayout();
            buildGauge();
        });
        RM.addEventListener("change", () => {
            root.classList.toggle("calm", calm());
            applyCursorMode();
            relayout();
        });
    }
    if (DEMO === "tour") later(tour, 60);
    if (!app.classList.contains("title")) hintSoon(600);
    setInterval(idleCheck, 500);
    // debug handles. kc.IDLE.ms shortens the attract timer; kc.cues() lists the sound cue table; kc.attract() starts the walk now.
    if (DEV)
        window.kc = {
            state,
            C,
            FOG,
            SCAN,
            HOLD,
            CAM,
            PAN,
            KEYS,
            SKINS,
            loop,
            scanned,
            seen,
            layout,
            tour,
            secret,
            navMove,
            walkTo,
            setSkin,
            camFor,
            zoneRect,
            IDLE,
            HIST,
            BOOT,
            PRE,
            GH,
            PORT,
            cues: () => SFX.cues(),
            attract: attractStart,
            attractStop,
            runBoot,
            startGame,
            pendFor,
            bezel,
            point,
            travel,
            FRAME,
            KB,
            LAST,
            TA,
            TP,
            SG,
            ANCH,
            frameSync,
            onResize,
            reveal,
            say,
            exec,
            compactLayout,
            mapShown,
            // for the captures: put a pane element in the middle of the pane and say where its centre now is
            centre(sel) {
                const el = $(sel),
                    pr = pane.getBoundingClientRect(),
                    r = el.getBoundingClientRect();
                pane.scrollTop += r.top - pr.top - (pr.height - r.height) / 2;
                const q = el.getBoundingClientRect();
                return [R(q.left + q.width / 2), R(q.top + q.height / 2)];
            },
            // checks for the captures: targets under 44px, anything on the map past its window, anything printed there under 12px
            audit() {
                const out = { small: [], off: [], tiny: [] },
                    vw = window.innerWidth,
                    vh = window.innerHeight,
                    title = app.classList.contains("title");
                const name = (el) =>
                    (el.id
                        ? "#" + el.id
                        : el.dataset.id ||
                          el.dataset.cmd ||
                          el.dataset.f ||
                          el.dataset.start ||
                          el.dataset.slab ||
                          el.className ||
                          el.tagName) +
                    ":" +
                    (el.textContent || "").trim().slice(0, 14);
                const shown = (el) => {
                    for (let n = el; n && n !== root; n = n.parentElement) {
                        const cs = getComputedStyle(n);
                        if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
                    }
                    return true;
                };
                $$(SEL + ", #cmd").forEach((el) => {
                    if (!shown(el) || el.disabled || (title ? !el.closest("#tcard, .hub") : !!el.closest("#tcard"))) return;
                    let r = el.getBoundingClientRect();
                    if (el.classList.contains("node")) {
                        const cs = getComputedStyle(el, "::before");
                        r = {
                            left: r.left + parseFloat(cs.left),
                            top: r.top + parseFloat(cs.top),
                            width: parseFloat(cs.width),
                            height: parseFloat(cs.height),
                        };
                    } else if (getComputedStyle(el).display === "inline") {
                        const q = el.getClientRects()[0];
                        if (q) r = q;
                    } else {
                        const cs = getComputedStyle(el, "::after");
                        if (cs.content !== "none" && cs.position === "absolute" && parseFloat(cs.height) > r.height)
                            r = {
                                left: r.left,
                                top: r.top,
                                width: Math.max(r.width, parseFloat(cs.width) || 0),
                                height: parseFloat(cs.height),
                            };
                    } // a hit area grown by a pseudo-element
                    if (r.left >= vw || r.top >= vh || r.left + r.width <= 0 || r.top + r.height <= 0) return;
                    if (r.width < 43.5 || r.height < 43.5) out.small.push(`${name(el)} ${R(r.width)}x${R(r.height)}`);
                });
                if (mapShown() && state.cur.proj === "map") {
                    const m = stage.getBoundingClientRect();
                    $$("#world .lbl, #world .note, #world .dot, #world .monitor, #world .name, #world .motd").forEach((el) => {
                        if (!shown(el)) return;
                        const r0 = el.getBoundingClientRect();
                        if (!r0.width) return;
                        const tw =
                            el.classList.contains("name") || el.classList.contains("motd")
                                ? (() => {
                                      const g = document.createRange();
                                      g.selectNodeContents(el);
                                      return g.getBoundingClientRect();
                                  })()
                                : r0;
                        if (tw.left < m.left - 0.5 || tw.right > m.right + 0.5 || tw.top < m.top - 0.5 || tw.bottom > m.bottom + 0.5)
                            out.off.push(
                                `${name(el.closest(".node") || el)} l${R(tw.left - m.left)} r${R(m.right - tw.right)} t${R(tw.top - m.top)} b${R(m.bottom - tw.bottom)}`,
                            );
                    });
                    $$("#world *").forEach((el) => {
                        if (!el.children.length && el.textContent.trim() && shown(el) && parseFloat(getComputedStyle(el).fontSize) < 12)
                            out.tiny.push(`${name(el)} ${getComputedStyle(el).fontSize}`);
                    });
                }
                return out;
            },
        };
}
