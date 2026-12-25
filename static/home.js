/* ============================================================
 * Home page — vanilla port of splotch's home.jsx.
 * Renders a small mandala that paints itself on a loop, plus the
 * "Open the studio" CTA that fires the cover animation.
 * ============================================================ */

(function () {
  const DEMO_FILLS = [
    "#7D90A3", "#A4AEB9", "#5C768F", "#8A99A4",
    "#6B7888", "#BAC2CB", "#4D6680", "#95A2AD",
    "#73818F", "#B0B8C1", "#647686", "#A4AEB9",
    "#5C768F", "#8A99A4", "#6B7888",
  ];

  // Mandala paths: outer-8, inner-6, center
  function buildDemoPaths() {
    const paths = [];
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      const cx = 100 + Math.cos(a) * 70;
      const cy = 100 + Math.sin(a) * 70;
      paths.push({ id: `o-${i}`, d: `M${cx} ${cy} m-18 0 a18 18 0 1 0 36 0 a18 18 0 1 0 -36 0 z`, cx, cy });
    }
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      const cx = 100 + Math.cos(a) * 32;
      const cy = 100 + Math.sin(a) * 32;
      paths.push({ id: `i-${i}`, d: `M${cx} ${cy} m-13 0 a13 13 0 1 0 26 0 a13 13 0 1 0 -26 0 z`, cx, cy });
    }
    paths.push({ id: "c", d: "M100 100 m-13 0 a13 13 0 1 0 26 0 a13 13 0 1 0 -26 0 z", cx: 100, cy: 100 });
    return paths;
  }

  const SVG_NS = "http://www.w3.org/2000/svg";

  function setupDemoAnimation() {
    const demoSvg = document.getElementById("homeDemoSvg");
    if (!demoSvg) return;

    const paths = buildDemoPaths();

    // Build the bg rect + path tree
    demoSvg.innerHTML = "";
    const bg = document.createElementNS(SVG_NS, "rect");
    bg.setAttribute("x", 0); bg.setAttribute("y", 0);
    bg.setAttribute("width", 200); bg.setAttribute("height", 200);
    bg.setAttribute("fill", "#EEF0F3");
    demoSvg.appendChild(bg);

    const pathEls = paths.map((p) => {
      const el = document.createElementNS(SVG_NS, "path");
      el.setAttribute("d", p.d);
      el.setAttribute("fill", "transparent");
      el.setAttribute("stroke", "#1E232A");
      el.setAttribute("stroke-width", "1.5");
      el.style.transition = "fill 0.4s ease";
      demoSvg.appendChild(el);
      return el;
    });

    // Animated brush cursor group
    const cursorG = document.createElementNS(SVG_NS, "g");
    cursorG.style.transition = "transform 0.35s cubic-bezier(.5,1.5,.5,1)";

    const cursorRing = document.createElementNS(SVG_NS, "circle");
    cursorRing.setAttribute("r", 14);
    cursorRing.setAttribute("fill", "none");
    cursorRing.setAttribute("stroke", "#2A2622");
    cursorRing.setAttribute("stroke-width", "1.2");
    cursorRing.setAttribute("stroke-dasharray", "2 3");
    cursorRing.setAttribute("opacity", "0.5");

    const pulseAnim = document.createElementNS(SVG_NS, "animate");
    pulseAnim.setAttribute("attributeName", "r");
    pulseAnim.setAttribute("values", "6;14;6");
    pulseAnim.setAttribute("dur", "0.8s");
    pulseAnim.setAttribute("repeatCount", "indefinite");
    cursorRing.appendChild(pulseAnim);

    const cursorDot = document.createElementNS(SVG_NS, "circle");
    cursorDot.setAttribute("r", 3);
    cursorDot.setAttribute("fill", "#2A2622");

    cursorG.appendChild(cursorRing);
    cursorG.appendChild(cursorDot);
    demoSvg.appendChild(cursorG);

    // Palette swatches under the demo
    const paletteEl = document.getElementById("homeDemoPalette");
    if (paletteEl) {
      paletteEl.innerHTML = "";
      DEMO_FILLS.slice(0, 8).forEach((c, i) => {
        const sw = document.createElement("span");
        sw.className = "demo-swatch";
        sw.style.background = c;
        sw.dataset.idx = i;
        paletteEl.appendChild(sw);
      });
    }

    // Drive the animation
    let step = 0;
    const totalSteps = paths.length + 6;
    const tick = () => {
      // Fill behavior: paths whose index < step get coloured
      pathEls.forEach((el, i) => {
        const filled = i < step;
        const color = DEMO_FILLS[i % DEMO_FILLS.length];
        el.setAttribute("fill", filled ? color : "transparent");
      });
      // Cursor follows the current target path
      const target = paths[step % paths.length];
      cursorRing.setAttribute("cx", target.cx);
      cursorRing.setAttribute("cy", target.cy);
      cursorDot.setAttribute("cx", target.cx);
      cursorDot.setAttribute("cy", target.cy);

      // Active swatch
      if (paletteEl) {
        [...paletteEl.children].forEach((sw, i) => {
          sw.classList.toggle("demo-swatch--active", i === step % 8);
        });
      }

      step = (step + 1) % totalSteps;
    };
    tick();
    return setInterval(tick, 380);
  }

  /* ----- Cover animation: swap .page--home-in / .page--studio-in classes ----- */
  function setupCoverAnimation() {
    const homeWrap   = document.getElementById("homePage");
    const studioWrap = document.getElementById("studioPage");
    const ctaBtn     = document.getElementById("homeCtaBtn");
    const backBtn    = document.getElementById("studioBackBtn");
    if (!homeWrap || !studioWrap) return;

    function goStudio() {
      homeWrap.classList.remove("page--home-in");
      homeWrap.classList.add("page--home-out");
      setTimeout(() => {
        studioWrap.classList.remove("page--studio-out");
        studioWrap.classList.add("page--studio-in");
      }, 600);
    }

    function goHome() {
      studioWrap.classList.remove("page--studio-in");
      studioWrap.classList.add("page--studio-out");
      setTimeout(() => {
        homeWrap.classList.remove("page--home-out");
        homeWrap.classList.add("page--home-in");
      }, 600);
    }

    if (ctaBtn)  ctaBtn.addEventListener("click", goStudio);
    if (backBtn) {
      backBtn.removeAttribute("disabled");
      backBtn.addEventListener("click", goHome);
    }
  }

  /* ----- Toast helper used by the studio (Save / Copy feedback) ----- */
  function setupToast() {
    let toastEl = null;
    let toastTimer = null;
    window.toast = (msg) => {
      if (!toastEl) {
        toastEl = document.createElement("div");
        toastEl.className = "splotch-toast";
        toastEl.style.cssText =
          "position:fixed;left:50%;bottom:32px;transform:translateX(-50%) translateY(20px);" +
          "background:var(--ink);color:var(--paper);padding:10px 18px;border-radius:var(--r-pill);" +
          "font-family:var(--mono);font-size:12px;letter-spacing:.02em;z-index:99999;" +
          "box-shadow:var(--shadow-card);opacity:0;transition:transform .25s,opacity .25s;pointer-events:none;";
        document.body.appendChild(toastEl);
      }
      toastEl.textContent = msg;
      requestAnimationFrame(() => {
        toastEl.style.opacity = "1";
        toastEl.style.transform = "translateX(-50%) translateY(0)";
      });
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toastEl.style.opacity = "0";
        toastEl.style.transform = "translateX(-50%) translateY(20px)";
      }, 2200);
    };
  }

  document.addEventListener("DOMContentLoaded", () => {
    setupDemoAnimation();
    setupCoverAnimation();
    setupToast();
  });
})();
