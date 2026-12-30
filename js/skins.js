// The cursor skins' script hooks (their markup is in index.html, their CSS in styles/cursor.css). Optional: a skin with no
// moving parts of its own needs none. Runs on import, before hud.js starts, with the page already parsed.
/* perf: KC_STEPCLOCK, the stepped loops of the cursor skins run from a timer.
   A stepped loop on a property Chrome cannot animate on the compositor (fill, stroke, background-color, a transform inside
   an svg) needs a main-thread frame on every vsync for as long as it runs, even with steps(1), and these ran nearly always
   (the waypoint's also while their glyph was not shown). Each loop is now a class or attribute change per step, made here.
   KC_STEPCLOCK({ el, attrs, period, at, cuts, key, shown, set }):
     key(html, cur) returns "" while the old CSS animation would not have existed, and otherwise a string that changes
       whenever it would have started over; the cycle is `period` ms long and starts `at` ms in (a negative
       animation-delay) each time the key changes;
     shown(html, cur), optional, says whether the glyph is on screen: while it is not, the cycle keeps its time and nothing
       is set;
     set(i) is called with the index of the last of `cuts` passed (ms into the cycle, ascending, cuts[0] = 0), -1 when off;
     el and attrs name what else to watch besides html[data-cursor], html's classes, #cur[data-s] and #cur's classes.
   Nothing loops under reduced motion or ?still (html.calm) or with the native cursor, as before. The timer sleeps while the
   glyph is not shown, the pointer is off the page or the tab is hidden; the step is worked out from the start time, so it
   comes back in step. ?slow=N stretches it the way it stretched the animations. */
window.KC_STEPCLOCK = function (o) {
    const html = document.documentElement,
        cur = document.getElementById("cur");
    if (!cur || !o.el || !window.MutationObserver) return;
    const SLOW = 1;
    const RM = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
    let key = "",
        t0 = 0,
        timer = 0,
        step = -1;
    function run() {
        clearTimeout(timer);
        timer = 0;
        const k = html.classList.contains("calm") || RM.matches || !html.classList.contains("hudcur") ? "" : o.key(html, cur),
            now = performance.now();
        if (k && k !== key) t0 = now - (o.at || 0) * SLOW;
        key = k;
        const seen = k && (!o.shown || o.shown(html, cur));
        let i = -1,
            wait = 0;
        if (seen) {
            const ph = ((now - t0) / SLOW) % o.period;
            i = 0;
            while (i + 1 < o.cuts.length && ph >= o.cuts[i + 1]) i++;
            wait = (i + 1 < o.cuts.length ? o.cuts[i + 1] : o.period) - ph;
        }
        if (i !== step) {
            step = i;
            o.set(i);
        }
        if (seen && !document.hidden && !cur.classList.contains("off")) timer = setTimeout(run, wait * SLOW + 1);
    }
    const mo = new MutationObserver(run);
    mo.observe(html, { attributes: true, attributeFilter: ["data-cursor", "class"] });
    mo.observe(cur, { attributes: true, attributeFilter: ["data-s", "class"] });
    if (o.attrs && o.attrs.length) mo.observe(o.el, { attributes: true, attributeFilter: o.attrs });
    document.addEventListener("visibilitychange", run);
    run();
};
/* cursor skin hooks: waypoint. The facing notch turns in 45 degree steps toward the direction of travel. */
(function () {
    let el = null,
        h = 5,
        ax = 0,
        ay = 0;
    const skin = () => (el && el.isConnected ? el : (el = document.querySelector("#cur .skin-waypoint")));
    window.KC_SKINS = window.KC_SKINS || {};
    window.KC_SKINS["waypoint"] = {
        // the glyph is centred on its hotspot: this is where the (hidden) unlocked brackets rest, so a lock opens out of the diamond
        idleBox: [-13, -13, 13, 13],
        pressBox: [-13, -13, 13, 13],
        reach: [-17, -17, 17, 17],
        // coming back from a press is not a new acquire: the fold-in plays only when a target is first met
        onState(state, prev) {
            const s = skin();
            if (!s) return;
            if (prev === "press") s.dataset.from = "press";
            else delete s.dataset.from;
        },
        // vx, vy, speed in px per second. The heading follows a smoothed direction: a fast sweep turns it within a few
        // samples, a slow nudge has to keep going for about a third of a second, and it has to swing 30 degrees past
        // the current step before it turns, so a wobbling hand does not make it chatter. Other units still work,
        // they only change how quickly it turns.
        onMove(vx, vy, speed) {
            const len = Math.hypot(vx, vy);
            if (!(len > 0) || speed === 0) return;
            const k = Math.min(0.3, Math.max(0.04, (speed || len) / 2000));
            ax = ax * (1 - k) + (vx / len) * k;
            ay = ay * (1 - k) + (vy / len) * k;
            if (Math.hypot(ax, ay) < 0.6) return;
            const a = Math.atan2(ay, ax),
                n = (Math.round(a / (Math.PI / 4)) + 8) % 8;
            if (n === h) return;
            let d = Math.abs(a - (h * Math.PI) / 4) % (Math.PI * 2);
            if (d > Math.PI) d = Math.PI * 2 - d;
            if (d < Math.PI / 6) return;
            h = n;
            const s = skin();
            if (s) s.dataset.h = String(h);
        },
    };
    // perf: the idle ping and the deny flip (see the CSS). Both old animations ran from the moment the skin was picked and
    // never started over, whatever the glyph was doing, so both cycles are keyed on the skin alone and only stepped while
    // their glyph is the one on screen.
    if (skin() && window.KC_STEPCLOCK) {
        window.KC_STEPCLOCK({
            el: el,
            period: 4200,
            cuts: [0, 126, 252],
            key: (html) => (html.dataset.cursor === "waypoint" ? "1" : ""),
            shown: (html, cur) => cur.dataset.s === "idle" && !cur.classList.contains("holding"),
            set: (i) => {
                if (el.classList.contains("wp-pg") !== (i === 1)) el.classList.toggle("wp-pg", i === 1);
            },
        });
        window.KC_STEPCLOCK({
            el: el,
            period: 500,
            cuts: [0, 250],
            key: (html) => (html.dataset.cursor === "waypoint" ? "1" : ""),
            shown: (html, cur) => cur.dataset.s === "deny" && !cur.classList.contains("holding"),
            set: (i) => {
                if (el.classList.contains("wp-fl") !== (i === 1)) el.classList.toggle("wp-fl", i === 1);
            },
        });
    }
})();
/* cursor skin "prompt": one small hook.
   While the pointer travels the wrapper carries .pr-mv, which holds the idle caret solid; it blinks again at rest.
   Without this block the skin still works: the caret always blinks. Nothing in the skin turns: the wedge's apex is the hot
   point wherever it is drawn, and the link underscore lies flat under it, so there is no heading to keep. */
(function () {
    let skin = null,
        rest = 0;
    function find() {
        if (!skin || !skin.isConnected) skin = document.querySelector("#cur .skin-prompt");
        return !!skin;
    }
    // perf: the idle caret's blink is the class pr-dim, set by the step clock instead of a fill animation (see the CSS). Same
    // clock as the old kc-pr-wait 2.4s steps(1): it starts over whenever the caret is shown at rest, tint for the first 1920ms
    // of every 2400ms and dim for the last 480ms.
    if (find() && window.KC_STEPCLOCK)
        window.KC_STEPCLOCK({
            el: skin,
            attrs: ["class"],
            period: 2400,
            cuts: [0, 1920],
            key: (html, cur) =>
                html.dataset.cursor === "prompt" && cur.dataset.s === "idle" && !skin.classList.contains("pr-mv") ? "1" : "",
            shown: (html, cur) => !cur.classList.contains("holding"),
            set: (i) => {
                if (skin.classList.contains("pr-dim") !== (i === 1)) skin.classList.toggle("pr-dim", i === 1);
            },
        });
    window.KC_SKINS = window.KC_SKINS || {};
    window.KC_SKINS.prompt = {
        // where the (hidden) unlocked brackets rest: round the corner and the caret behind it (20 by 28 at --cs 1), so a lock
        // opens out of the glyph; and the fused block on a press. reach is the deny cross and the hold row over a slab.
        idleBox: [-5, -5, 25, 33],
        pressBox: [-5, -5, 21, 21],
        reach: [-3, -3, 60, 36],
        onMove() {
            if (!find()) return;
            // the caret stops blinking while the pointer travels and picks the blink up again 400ms after it rests
            if (!rest) skin.classList.add("pr-mv");
            clearTimeout(rest);
            rest = setTimeout(() => {
                rest = 0;
                if (skin) skin.classList.remove("pr-mv");
            }, 400);
        },
    };
})();
/* BEAM cursor skin: hooks.
   onMove(vx, vy, speed) draws the phosphor smear behind the point. vx and vy are the pointer velocity in px per second
   (what the host reports), speed is their length. The smear is 0 to 40px long in 4px steps, turns in 15 degree steps,
   and clears itself 80ms after the last call, so the host never has to report a stop.
   idleBox is optional data for the host, not a hook: where the unlocked brackets rest, as offsets from the hotspot
   (left, top, right, bottom, in px at --cs 1). This skin hides the brackets until they lock, so with this box the four
   corner sparks leave from the point itself instead of from the arrow's old footprint. */
(function () {
    let el = null,
        timer = 0,
        len = -1,
        ang = 0;
    function set(l, a) {
        if (!el || !el.isConnected) el = document.querySelector("#cur .skin-beam");
        if (!el || (l === len && a === ang)) return;
        len = l;
        ang = a;
        el.style.setProperty("--bm-len", l + "px");
        el.style.setProperty("--bm-ang", a + "deg");
    }
    (window.KC_SKINS = window.KC_SKINS || {}).beam = {
        idleBox: [-9, -9, 10, 10],
        pressBox: [-9, -9, 10, 10],
        reach: [-21, -21, 22, 22],
        onMove(vx, vy, speed) {
            const l = speed < 300 ? 0 : Math.min(10, Math.round(speed / 200)) * 4;
            set(l, l ? Math.round((Math.atan2(-vy, -vx) * 12) / Math.PI) * 15 : ang);
            clearTimeout(timer);
            if (l) timer = setTimeout(() => set(0, ang), 80);
        },
    };
    // perf: the idle redraw of the raster tick (see the CSS): data-rt steps 0 to 5 through each 3.6s cycle, entered 600ms in
    const bm = document.querySelector("#cur .skin-beam");
    if (bm && window.KC_STEPCLOCK)
        window.KC_STEPCLOCK({
            el: bm,
            period: 3600,
            at: 600,
            cuts: [0, 54, 126, 198, 270, 342],
            key: (html, cur) => (html.dataset.cursor === "beam" && cur.dataset.s === "idle" ? "1" : ""),
            set: (i) => {
                if (i < 0 || i === 5) bm.removeAttribute("data-rt");
                else bm.dataset.rt = String(i);
            },
        });
})();
