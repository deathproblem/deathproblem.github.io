(() => {
  const canvas = document.getElementById("eyeCanvas");
  const motionBtn = document.getElementById("motionBtn");
  const tiktokBtn = document.getElementById("tiktokBtn");
  const toastEl = document.getElementById("toast");
  const gazeHud = document.getElementById("gazeHud");
  const cursorRing = document.getElementById("cursorRing");
  const cursorDot = document.getElementById("cursorDot");
  const themeButtons = Array.from(document.querySelectorAll("[data-theme]"));

  // Candidate glyphs — auto-sorted by real measured pixel density for banding-free shading
  const CANDIDATE_GLYPHS = " .'`^\",:;!i><~+_-?/|\\()[]{}1tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";

  // Cinema-grade palettes with backlit iris caustics & atmosphere aura
  const THEMES = {
    crimson: {
      irisCore: [1.0, 0.24, 0.22],
      irisMid: [0.84, 0.08, 0.14],
      irisEdge: [0.22, 0.02, 0.05],
      amberRing: [1.0, 0.54, 0.16],
      aura: [0.95, 0.12, 0.24],
      skin: [0.74, 0.62, 0.6],
      sclera: [0.98, 0.94, 0.92],
      vein: [0.84, 0.16, 0.22],
    },
    silver: {
      irisCore: [0.78, 0.94, 1.0],
      irisMid: [0.34, 0.6, 0.86],
      irisEdge: [0.08, 0.15, 0.28],
      amberRing: [0.92, 0.95, 1.0],
      aura: [0.46, 0.78, 1.0],
      skin: [0.7, 0.72, 0.76],
      sclera: [0.96, 0.98, 1.0],
      vein: [0.56, 0.54, 0.68],
    },
    violet: {
      irisCore: [0.88, 0.44, 1.0],
      irisMid: [0.56, 0.16, 0.92],
      irisEdge: [0.16, 0.03, 0.34],
      amberRing: [1.0, 0.48, 0.88],
      aura: [0.72, 0.28, 1.0],
      skin: [0.72, 0.62, 0.76],
      sclera: [0.96, 0.93, 1.0],
      vein: [0.74, 0.24, 0.88],
    },
  };

  const THEME_ORDER = ["crimson", "silver", "violet"];
  const COLOR_KEYS = ["irisCore", "irisMid", "irisEdge", "amberRing", "aura", "skin", "sclera", "vein"];

  function loadStoredTheme() {
    try {
      const saved = window.localStorage.getItem("dp-theme");
      if (saved && THEMES[saved]) return saved;
    } catch {
      // Ignore storage restrictions
    }
    return "crimson";
  }

  function saveTheme(name) {
    try {
      window.localStorage.setItem("dp-theme", name);
    } catch {
      // Ignore storage restrictions
    }
  }

  function cloneTheme(t) {
    const out = {};
    for (const k of COLOR_KEYS) out[k] = t[k].slice();
    return out;
  }

  let toastTimer = 0;
  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("is-open");
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove("is-open");
    }, 1800);
  }

  const prefersReducedMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let currentTheme = loadStoredTheme();
  const displayColors = cloneTheme(THEMES[currentTheme]);
  let motionEnabled = !prefersReducedMotion;

  const eye = {
    targetX: 0,
    targetY: 0,
    lookX: 0,
    lookY: 0,
    velX: 0,
    velY: 0,
    saccadeX: 0,
    saccadeY: 0,
    saccadeTimer: 0.9,
    idleTimer: 2.0,
    lastInteract: -10,
    openness: 1,
    blinkTimer: 2.8,
    blinkProgress: 0,
    isBlinking: false,
    doubleBlink: false,
    blinkCount: 0,
    pupilPulse: 0,
    blinkDilate: 0,
    pulseTime: 10,
    pulseOriginX: 0,
    pulseOriginY: 0,
  };

  // Smooth custom reticle cursor state (desktop only)
  const reticle = {
    x: window.innerWidth * 0.5,
    y: window.innerHeight * 0.5,
    rx: window.innerWidth * 0.5,
    ry: window.innerHeight * 0.5,
    lastDx: -999,
    lastDy: -999,
    lastRx: -999,
    lastRy: -999,
    visible: false,
  };

  function firePulse(normX = 0, normY = 0) {
    eye.pulseTime = 0;
    eye.pulseOriginX = normX;
    eye.pulseOriginY = normY;
  }

  function syncThemeUI(name) {
    document.body.dataset.theme = name;
    themeButtons.forEach((btn) => {
      const active = btn.dataset.theme === name;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
  }

  function syncMotionUI() {
    motionBtn.classList.toggle("active", motionEnabled);
    motionBtn.setAttribute("aria-pressed", String(motionEnabled));
    motionBtn.textContent = motionEnabled ? "MOTION: ON" : "MOTION: OFF";
  }

  function setTheme(name) {
    if (!THEMES[name]) return;
    const changed = currentTheme !== name;
    currentTheme = name;
    syncThemeUI(name);
    saveTheme(name);
    if (changed) {
      firePulse(eye.lookX * 0.24, eye.lookY * 0.12);
    }
  }

  function triggerBlink(withPulse = true) {
    if (!eye.isBlinking) {
      eye.isBlinking = true;
      eye.blinkProgress = 0;
      eye.blinkCount += 1;
      if (withPulse) firePulse(eye.lookX * 0.24, eye.lookY * 0.12);
    }
  }

  function formatSigned(v) {
    return `${v >= 0 ? "+" : "-"}${Math.abs(v).toFixed(2)}`;
  }

  let lastHudUpdate = 0;
  let lastHudText = "";
  function updateHud(now) {
    if (!gazeHud || now - lastHudUpdate < 90) return;
    lastHudUpdate = now;
    const b = String(eye.blinkCount % 1000).padStart(3, "0");
    const txt = `X ${formatSigned(eye.lookX)}  Y ${formatSigned(eye.lookY)}  ·  BLINK ${b}`;
    if (txt !== lastHudText) {
      lastHudText = txt;
      gazeHud.textContent = txt;
    }
  }

  function updateReticle() {
    if (!reticle.visible || !cursorRing || !cursorDot) return;
    reticle.rx += (reticle.x - reticle.rx) * 0.24;
    reticle.ry += (reticle.y - reticle.ry) * 0.24;

    if (Math.abs(reticle.x - reticle.lastDx) > 0.2 || Math.abs(reticle.y - reticle.lastDy) > 0.2) {
      reticle.lastDx = reticle.x;
      reticle.lastDy = reticle.y;
      cursorDot.style.transform = `translate3d(${reticle.x.toFixed(1)}px, ${reticle.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
    if (Math.abs(reticle.rx - reticle.lastRx) > 0.2 || Math.abs(reticle.ry - reticle.lastRy) > 0.2) {
      reticle.lastRx = reticle.rx;
      reticle.lastRy = reticle.ry;
      cursorRing.style.transform = `translate3d(${reticle.rx.toFixed(1)}px, ${reticle.ry.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  }

  function updateEyeState(dt, elapsed) {
    const targetPalette = THEMES[currentTheme];
    const colorBlend = Math.min(1, dt * 8.0);
    for (const k of COLOR_KEYS) {
      const cur = displayColors[k];
      const tgt = targetPalette[k];
      cur[0] += (tgt[0] - cur[0]) * colorBlend;
      cur[1] += (tgt[1] - cur[1]) * colorBlend;
      cur[2] += (tgt[2] - cur[2]) * colorBlend;
    }

    if (eye.pulseTime < 2.2) {
      eye.pulseTime += dt;
    }

    if (!motionEnabled) return;

    if (elapsed - eye.lastInteract > 2.6) {
      eye.idleTimer -= dt;
      if (eye.idleTimer <= 0) {
        if (Math.random() < 0.3) {
          eye.targetX = 0;
          eye.targetY = 0;
          eye.idleTimer = 1.6 + Math.random() * 1.4;
        } else {
          eye.targetX = (Math.random() - 0.5) * 1.35;
          eye.targetY = (Math.random() - 0.5) * 0.9;
          eye.idleTimer = 1.1 + Math.random() * 1.8;
        }
      }
    }

    eye.saccadeTimer -= dt;
    if (eye.saccadeTimer <= 0) {
      eye.saccadeX = (Math.random() - 0.5) * 0.016;
      eye.saccadeY = (Math.random() - 0.5) * 0.012;
      eye.saccadeTimer = 0.45 + Math.random() * 1.3;
    }

    const stiffness = 68;
    const damping = 13.5;
    const ax = (eye.targetX + eye.saccadeX - eye.lookX) * stiffness - eye.velX * damping;
    const ay = (eye.targetY + eye.saccadeY - eye.lookY) * stiffness - eye.velY * damping;
    eye.velX += ax * dt;
    eye.velY += ay * dt;
    eye.lookX += eye.velX * dt;
    eye.lookY += eye.velY * dt;

    eye.blinkDilate = Math.max(0, eye.blinkDilate - dt * 0.04);
    const gazeDist = Math.min(1, Math.hypot(eye.lookX, eye.lookY));
    eye.pupilPulse =
      Math.sin(elapsed * 1.35) * 0.008 +
      Math.sin(elapsed * 2.95) * 0.003 +
      gazeDist * 0.01 +
      eye.blinkDilate;

    if (!eye.isBlinking) {
      eye.blinkTimer -= dt;
      if (eye.blinkTimer <= 0) {
        eye.isBlinking = true;
        eye.blinkProgress = 0;
        eye.blinkCount += 1;
        eye.doubleBlink = Math.random() < 0.24;
      }
      eye.openness = 1;
    } else {
      eye.blinkProgress += dt * 3.5;
      if (eye.blinkProgress >= 1) {
        if (eye.doubleBlink) {
          eye.doubleBlink = false;
          eye.blinkProgress = 0;
          eye.blinkCount += 1;
        } else {
          eye.isBlinking = false;
          eye.blinkProgress = 0;
          eye.openness = 1;
          eye.blinkDilate = 0.015;
          eye.blinkTimer = 2.6 + Math.random() * 3.6;
        }
      } else {
        const p = eye.blinkProgress;
        const wave = p < 0.4
          ? Math.sin((p / 0.4) * (Math.PI * 0.5))
          : Math.cos(((p - 0.4) / 0.6) * (Math.PI * 0.5));
        eye.openness = 1 - wave;
      }
    }
  }

  function bindGlobalEvents(aimFn) {
    window.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "touch") {
        reticle.x = e.clientX;
        reticle.y = e.clientY;
        if (!reticle.visible) {
          reticle.rx = e.clientX;
          reticle.ry = e.clientY;
          reticle.visible = true;
          cursorRing && cursorRing.classList.add("is-visible");
          cursorDot && cursorDot.classList.add("is-visible");
        }
      }
      aimFn(e.clientX, e.clientY);
    }, { passive: true });

    document.documentElement.addEventListener("mouseleave", () => {
      eye.targetX = 0;
      eye.targetY = 0;
      reticle.visible = false;
      cursorRing && cursorRing.classList.remove("is-visible");
      cursorDot && cursorDot.classList.remove("is-visible");
    });

    window.addEventListener("pointerdown", () => {
      cursorRing && cursorRing.classList.add("is-press");
    }, { passive: true });

    window.addEventListener("pointerup", () => {
      cursorRing && cursorRing.classList.remove("is-press");
    }, { passive: true });

    canvas.addEventListener("pointerdown", (e) => {
      aimFn(e.clientX, e.clientY);
      const isPortrait = window.innerWidth <= window.innerHeight;
      const scale = isPortrait
        ? window.innerWidth * 0.56
        : Math.min(window.innerWidth * 0.42, window.innerHeight * 0.68);
      const cy = window.innerHeight * (isPortrait ? 0.51 : 0.53);
      const px = (e.clientX - window.innerWidth * 0.5) / Math.max(1, scale);
      const py = -(e.clientY - cy) / Math.max(1, scale);
      firePulse(px, py);
      triggerBlink(false);
    });

    canvas.addEventListener(
      "touchmove",
      (e) => {
        if (e.touches && e.touches.length > 0) {
          aimFn(e.touches[0].clientX, e.touches[0].clientY);
        }
      },
      { passive: true }
    );

    document.querySelectorAll("a, button").forEach((el) => {
      el.addEventListener("pointerenter", () => cursorRing && cursorRing.classList.add("is-hover"));
      el.addEventListener("pointerleave", () => cursorRing && cursorRing.classList.remove("is-hover"));
    });

    themeButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        setTheme(btn.dataset.theme);
      });
    });

    motionBtn.addEventListener("click", () => {
      motionEnabled = !motionEnabled;
      syncMotionUI();
    });

    if (tiktokBtn) {
      tiktokBtn.addEventListener("click", () => {
        showToast("TikTok скоро появится");
      });
    }

    window.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target && e.target.tagName) || "";
      if (e.code === "Space" && tag !== "BUTTON" && tag !== "A") {
        e.preventDefault();
        triggerBlink(true);
      } else if (e.key === "1" || e.key === "2" || e.key === "3") {
        setTheme(THEME_ORDER[Number(e.key) - 1]);
      } else if (e.key === "m" || e.key === "M" || e.key === "ь" || e.key === "Ь") {
        motionEnabled = !motionEnabled;
        syncMotionUI();
      }
    });
  }

  function initCanvas2DFallback() {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let w = 0;
    let h = 0;
    let lastTime = 0;
    let elapsed = 0;

    function resize2D() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function toRGB(arr) {
      return `rgb(${Math.round(arr[0] * 255)}, ${Math.round(arr[1] * 255)}, ${Math.round(arr[2] * 255)})`;
    }

    function tick2D(now) {
      if (document.hidden) {
        lastTime = 0;
        requestAnimationFrame(tick2D);
        return;
      }
      if (!lastTime) lastTime = now;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      if (motionEnabled) elapsed += dt;

      updateEyeState(dt, elapsed);
      updateReticle();
      updateHud(now);

      ctx.fillStyle = "#040406";
      ctx.fillRect(0, 0, w, h);

      const scale = Math.min(w * 0.42, h * 0.62);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const open = Math.max(0.04, eye.openness);
      const hw = scale * 0.85;
      const hh = scale * 0.34 * open;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - hw, cy);
      ctx.quadraticCurveTo(cx, cy - hh * 1.45, cx + hw, cy);
      ctx.quadraticCurveTo(cx, cy + hh * 1.25, cx - hw, cy);
      ctx.closePath();
      ctx.fillStyle = toRGB(displayColors.sclera);
      ctx.fill();
      ctx.clip();

      const ix = cx + eye.lookX * scale * 0.24;
      const iy = cy - eye.lookY * scale * 0.12;
      const ir = scale * 0.27;
      const grad = ctx.createRadialGradient(ix, iy, ir * 0.2, ix, iy, ir);
      grad.addColorStop(0, toRGB(displayColors.irisCore));
      grad.addColorStop(0.65, toRGB(displayColors.irisMid));
      grad.addColorStop(1, toRGB(displayColors.irisEdge));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ix, iy, ir, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#040406";
      ctx.beginPath();
      ctx.arc(ix, iy, scale * (0.105 + eye.pupilPulse), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.fillRect(ix - ir * 0.42, iy - ir * 0.42, ir * 0.24, ir * 0.18);
      ctx.restore();

      requestAnimationFrame(tick2D);
    }

    function aim2D(x, y) {
      eye.lastInteract = elapsed;
      const dx = x - w * 0.5;
      const dy = -(y - h * 0.5);
      const norm = Math.max(Math.min(w, h) * 0.44, Math.hypot(dx, dy));
      eye.targetX = Math.max(-1, Math.min(1, dx / norm));
      eye.targetY = Math.max(-1, Math.min(1, dy / norm));
    }

    bindGlobalEvents(aim2D);
    window.addEventListener("resize", resize2D);
    syncThemeUI(currentTheme);
    syncMotionUI();
    resize2D();
    requestAnimationFrame(tick2D);
  }

  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance",
  });

  if (!gl) {
    initCanvas2DFallback();
    return;
  }

  // Detect software WebGL (e.g. Chrome with hardware acceleration disabled / SwiftShader)
  let isSoftwareGL = false;
  try {
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    isSoftwareGL = /swiftshader|llvmpipe|software|microsoft basic/i.test(renderer);
  } catch {
    isSoftwareGL = false;
  }

  // Two-pass GPU pipeline:
  //   Pass 1 renders the photorealistic eye into a low-res FBO (1 pixel per ASCII cell -> ~90x faster!)
  //   Pass 2 maps each cell color to its density-sorted microscopic glyph at full native Retina resolution!
  const vertSrc = `
    attribute vec2 aPos;
    void main() {
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const eyeFragSrc = `
    precision highp float;

    uniform vec2 uResolution;
    uniform vec2 uCellSize;
    uniform vec2 uLook;
    uniform float uOpen;
    uniform float uTime;
    uniform float uPupilPulse;
    uniform float uPulseTime;
    uniform vec2 uPulseOrigin;

    uniform vec3 uIrisCore;
    uniform vec3 uIrisMid;
    uniform vec3 uIrisEdge;
    uniform vec3 uAmberRing;
    uniform vec3 uAura;
    uniform vec3 uSkin;
    uniform vec3 uSclera;
    uniform vec3 uVein;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 3; i++) {
        v += a * noise(p);
        p *= 2.07;
        a *= 0.5;
      }
      return v;
    }

    vec3 evalEye(vec2 p, vec2 look, float open, float t, float pupilPulse) {
      float skinGrain = fbm(p * 34.0);

      // Human almond eyelid contour (asymmetric inner tear duct on left)
      float eyeHalfW = 0.88;
      float ax = clamp(abs(p.x) / eyeHalfW, 0.0, 1.0);
      float arch = pow(max(0.0, 1.0 - ax * ax), 0.72);
      float innerDip = p.x < 0.0
        ? -0.028 * smoothstep(0.0, -0.88, p.x)
        : 0.018 * smoothstep(0.0, 0.88, p.x);

      float openU = 0.35 * (0.03 + 0.97 * open) - (1.0 - open) * 0.11;
      float openL = 0.285 * (0.14 + 0.86 * open);

      float peakT = (p.x + 0.08) * 1.4;
      float peakShift = exp(-(peakT * peakT)) * 0.032 * open;
      float upperLid = arch * openU + peakShift + innerDip;
      float lowerLid = -arch * openL + innerDip * 0.5;

      float socketDist = length(vec2(p.x * 0.66, (p.y - 0.06) * 1.12));
      float socketFade = 1.0 - smoothstep(0.46, 1.32, socketDist);

      float creaseY = upperLid + 0.115 * arch + 0.015;
      float creaseT = (p.y - creaseY) / 0.022;
      float creaseDark = 1.0 - 0.65 * exp(-(creaseT * creaseT)) * smoothstep(0.95, 0.2, abs(p.x));

      float browBone = smoothstep(creaseY, creaseY + 0.14, p.y) * (1.0 - smoothstep(creaseY + 0.14, creaseY + 0.36, p.y));
      float underT = (p.y - (lowerLid - 0.09)) / 0.075;
      float underShadow = 1.0 - 0.44 * exp(-(underT * underT)) * smoothstep(0.86, 0.1, abs(p.x));

      float faceLight = 0.54 + 0.46 * clamp(0.42 - p.x * 0.25 + p.y * 0.55, 0.0, 1.0);
      vec3 skinCol = uSkin * (0.28 + 0.44 * browBone + 0.13 * skinGrain) * creaseDark * underShadow * faceLight;

      float rimT = abs(p.y - (lowerLid - 0.014)) / 0.012;
      float lowerMarginRim = exp(-(rimT * rimT)) * smoothstep(0.82, 0.2, abs(p.x));
      skinCol += uSkin * 0.18 * lowerMarginRim;

      // Arched eyebrow
      float browY = 0.52 + 0.09 * cos(p.x * 1.55) - (p.x > 0.15 ? (p.x - 0.15) * 0.17 : 0.0);
      float browThick = 0.082 * (1.0 - smoothstep(0.48, 1.08, abs(p.x)));
      float browD = abs(p.y - browY);
      if (browD < browThick && abs(p.x) < 1.06) {
        float hairAngle = p.x * 78.0 - p.y * 36.0;
        float hairs = fbm(vec2(hairAngle, p.y * 12.0));
        float browMask = (1.0 - browD / max(0.001, browThick)) * smoothstep(0.32, 0.72, hairs);
        skinCol = mix(skinCol, uSkin * 0.12, browMask * 0.88);
      }

      vec2 irisCenter = look * vec2(0.24, 0.12);
      vec2 corneaCenter = look * vec2(0.29, 0.148);

      float auraDist = length((p - irisCenter * 0.4) * vec2(0.62, 1.05));
      float auraGlow = exp(-auraDist * auraDist * 2.2) * (0.16 + 0.04 * sin(t * 1.4));
      vec3 col = skinCol * socketFade + uAura * auraGlow * (0.45 + 0.55 * open);

      // Inside eyeball aperture
      bool inAperture = p.y < upperLid && p.y > lowerLid && abs(p.x) < eyeHalfW;
      if (inAperture && open > 0.035) {
        vec2 d = p - irisCenter;
        float dist = length(d);
        float irisR = 0.278;
        float pupilR = 0.103 + pupilPulse;

        float z = sqrt(max(0.0, 1.0 - clamp(p.x * p.x * 0.58 + p.y * p.y * 1.25, 0.0, 1.0)));
        vec3 nrm = normalize(vec3(p.x * 0.65, p.y * 1.05, z));
        vec3 lightDir = normalize(vec3(-0.45, 0.55, 0.7));
        float diffuse = clamp(dot(nrm, lightDir), 0.0, 1.0);

        float upperShadow = smoothstep(upperLid, upperLid - 0.135, p.y);
        float lowerRimAO = smoothstep(lowerLid, lowerLid + 0.045, p.y);
        float eyeAO = (0.28 + 0.72 * upperShadow) * (0.72 + 0.28 * lowerRimAO);

        float veinN1 = abs(fbm(vec2(p.x * 9.0, p.y * 14.0 + fbm(p * 12.0) * 1.4)) - 0.5);
        float veinLine = smoothstep(0.032, 0.004, veinN1);
        float cornerMask = smoothstep(0.22, 0.85, abs(p.x));
        vec3 eyeCol = mix(uSclera, uVein, veinLine * cornerMask * 0.62);

        float caruncle = smoothstep(-0.68, -0.82, p.x);
        vec3 caruncleCol = mix(uVein, uSkin, 0.35) * (0.78 + 0.34 * skinGrain);
        eyeCol = mix(eyeCol, caruncleCol, caruncle * 0.86);

        float irisAO = 1.0 - 0.32 * smoothstep(irisR + 0.052, irisR, dist);
        eyeCol *= (0.45 + 0.55 * diffuse) * eyeAO * irisAO;

        float waterline = 1.0 - smoothstep(0.0, 0.022, p.y - lowerLid);
        float meniscusSpec = (1.0 - smoothstep(0.0, 0.01, p.y - lowerLid)) * (0.72 + 0.28 * sin(p.x * 16.0 + t * 1.4));
        eyeCol = mix(eyeCol, uSclera * 1.1, waterline * 0.58 * smoothstep(0.84, 0.26, abs(p.x)));
        eyeCol += vec3(0.28) * meniscusSpec * smoothstep(0.66, 0.0, abs(p.x - irisCenter.x));

        // Photorealistic Iris with vivid subsurface caustic glow
        if (dist < irisR + 0.014) {
          float angle = atan(d.y, d.x);
          float rNorm = clamp((dist - pupilR) / (irisR - pupilR), 0.0, 1.0);

          float f1 = fbm(vec2(angle * 16.0, rNorm * 4.5));
          float f2 = fbm(vec2(angle * 34.0 + 3.1, rNorm * 8.0));
          float radialLines = 0.52 * sin(angle * 58.0 + f1 * 3.8) + 0.48 * sin(angle * 102.0 - f2 * 2.8);
          float fibers = clamp(0.46 + 0.36 * f1 + 0.28 * radialLines, 0.0, 1.0);

          float crypt = smoothstep(0.57, 0.77, fbm(vec2(angle * 9.0, rNorm * 6.0))) *
                        smoothstep(0.12, 0.25, rNorm) * (1.0 - smoothstep(0.6, 0.85, rNorm));

          float colT = (rNorm - (0.24 + 0.07 * f1)) / 0.072;
          float collarette = exp(-(colT * colT));

          vec3 irisCol = mix(uIrisCore, uIrisMid, smoothstep(0.06, 0.58, rNorm));
          irisCol = mix(irisCol, uAmberRing, collarette * 0.54);
          irisCol = mix(irisCol, uIrisEdge, smoothstep(0.68, 0.98, rNorm));

          float limbus = 1.0 - 0.82 * smoothstep(0.83, 1.0, rNorm);

          float causticDot = clamp(dot(normalize(d + vec2(0.0001)), vec2(0.58, -0.68)), 0.0, 1.0);
          float bowlLight = 0.85 + 1.35 * causticDot * causticDot;
          float irisLife = 0.95 + 0.05 * sin(t * 1.2 + angle * 2.0);

          irisCol *= (0.72 + 1.15 * fibers) * (1.0 - 0.45 * crypt) * limbus * bowlLight * irisLife;
          irisCol += uIrisCore * (0.18 + causticDot * 0.44) * (1.0 - abs(rNorm - 0.42) * 1.45) * limbus;
          irisCol += uAmberRing * collarette * 0.28 * limbus;
          irisCol *= (0.48 + 0.52 * upperShadow);

          float pupilMask = 1.0 - smoothstep(pupilR - 0.012, pupilR + 0.014, dist);
          irisCol = mix(irisCol, vec3(0.01, 0.01, 0.014), pupilMask);

          float irisAlpha = 1.0 - smoothstep(irisR - 0.012, irisR + 0.012, dist);
          eyeCol = mix(eyeCol, irisCol, irisAlpha);
        }

        // Rounded wet corneal window reflection with 3D parallax
        vec2 winPos = p - (corneaCenter + vec2(-0.086, 0.08));
        vec2 winQ = abs(winPos) - vec2(0.032, 0.022);
        float winDist = length(max(winQ, 0.0)) + min(max(winQ.x, winQ.y), 0.0) - 0.01;
        float winMask = 1.0 - smoothstep(0.0, 0.012, winDist);
        float mullion = 1.0 - 0.38 * (1.0 - smoothstep(0.002, 0.007, min(abs(winPos.x), abs(winPos.y))));
        float catchShimmer = 0.94 + 0.06 * sin(t * 2.1);
        eyeCol = mix(eyeCol, vec3(1.0), winMask * mullion * 0.95 * catchShimmer);

        float glintHalo = exp(-dot(winPos, winPos) * 90.0) * 0.22;
        eyeCol += vec3(1.0) * glintHalo;

        float secSpec = 1.0 - smoothstep(0.008, 0.022, length(p - (corneaCenter + vec2(0.082, -0.072))));
        eyeCol = mix(eyeCol, vec3(0.95, 0.98, 1.0), secSpec * 0.72);

        col = eyeCol;
      }

      // Eyelash line & curved tapered two-layer lashes
      float distU = p.y - upperLid;
      if (abs(p.x) < eyeHalfW + 0.045) {
        float lashT = distU / 0.016;
        float lashLine = exp(-(lashT * lashT));
        col *= 1.0 - 0.88 * lashLine;

        if (open > 0.14) {
          float lashLen = 0.092 + 0.072 * smoothstep(-0.3, 0.78, p.x);
          if (distU > -0.005 && distU < lashLen) {
            float lt = distU / lashLen;
            float curve = lt * lt * (p.x > 0.0 ? 0.085 : -0.044);
            float clump = fbm(vec2(p.x * 20.0, 1.0)) * 2.2;
            float lFreq1 = sin((p.x - curve) * 114.0 + clump);
            float lFreq2 = sin((p.x - curve * 0.78) * 158.0 - clump * 0.8);
            float lashMask = max(
              smoothstep(0.54 + lt * 0.3, 0.88, lFreq1),
              smoothstep(0.72 + lt * 0.2, 0.95, lFreq2) * 0.78
            ) * (1.0 - lt * 0.78);
            col = mix(col, vec3(0.015, 0.015, 0.02), lashMask * 0.93);
          }
        } else {
          float closedLashLen = 0.055;
          float distDown = upperLid - p.y;
          if (distDown > 0.0 && distDown < closedLashLen) {
            float lt = distDown / closedLashLen;
            float lFreq = sin((p.x - lt * lt * 0.04) * 118.0);
            float lashMask = smoothstep(0.58 + lt * 0.28, 0.9, lFreq) * (1.0 - lt * 0.85);
            col = mix(col, vec3(0.015, 0.015, 0.02), lashMask * 0.9);
          }
        }

        float distL = lowerLid - p.y;
        float lowerLen = 0.058;
        if (distL > 0.0 && distL < lowerLen && abs(p.x) < 0.78 && open > 0.2) {
          float tl = distL / lowerLen;
          float llFreq = sin((p.x + tl * 0.02) * 124.0);
          float llMask = smoothstep(0.72 + tl * 0.18, 0.94, llFreq) * (1.0 - tl);
          col = mix(col, vec3(0.024, 0.024, 0.028), llMask * 0.65);
        }
      }

      // Drifting atmospheric micro-sparks
      vec2 sparkGrid = p * 5.2 + vec2(0.0, -t * 0.28);
      vec2 si = floor(sparkGrid);
      vec2 sf = fract(sparkGrid) - 0.5;
      float sr = hash(si);
      if (sr > 0.93) {
        vec2 offset = vec2(hash(si + 1.7) - 0.5, hash(si + 3.1) - 0.5) * 0.55;
        float sd = length(sf - offset);
        float twinkle = 0.45 + 0.55 * sin(t * 2.6 + sr * 60.0);
        float spark = exp(-sd * sd * 95.0) * twinkle * 0.42;
        col += uAura * spark * smoothstep(0.2, 0.75, length(p * vec2(0.75, 1.0)));
      }

      return col;
    }

    void main() {
      // gl_FragCoord.xy here is exact cell center (cell + 0.5) inside the FBO!
      vec2 cell = floor(gl_FragCoord.xy);
      vec2 centerPx = gl_FragCoord.xy * uCellSize;

      float isPortrait = step(uResolution.x, uResolution.y);
      float scale = mix(
        min(uResolution.x * 0.42, uResolution.y * 0.68),
        uResolution.x * 0.56,
        isPortrait
      );
      float centerY = mix(0.47, 0.49, isPortrait);
      vec2 p = (centerPx - uResolution * vec2(0.5, centerY)) / scale;

      float pDist = length(p - uPulseOrigin);
      float waveRadius = uPulseTime * 1.45;
      float ringEnv = exp(-uPulseTime * 2.4);
      float ringT = (pDist - waveRadius) / 0.085;
      float wave = exp(-(ringT * ringT)) * ringEnv;

      vec3 col = evalEye(p, uLook, uOpen, uTime, uPupilPulse);
      if (wave > 0.025) {
        float ca = wave * 0.018;
        vec2 dir = normalize(p - uPulseOrigin + vec2(0.0001));
        col.r = evalEye(p + dir * ca, uLook, uOpen, uTime, uPupilPulse).r;
        col.b = evalEye(p - dir * ca, uLook, uOpen, uTime, uPupilPulse).b;
        col += uAura * wave * 0.46;
      }

      float vig = 1.0 - smoothstep(0.56, 1.42, length(p * vec2(0.7, 1.0)));
      float scan = 0.96 + 0.04 * sin(centerPx.y * 1.15);
      float grain = (hash(cell + floor(uTime * 12.0)) - 0.5) * 0.024;
      col = max(vec3(0.0), col * vig * scan + grain * vig);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;

  // Ultra-fast Pass 2: just 2 texture fetches per screen pixel!
  const asciiFragSrc = `
    precision highp float;

    uniform vec2 uCellSize;
    uniform vec2 uGridSize;
    uniform float uGlyphCount;
    uniform float uAtlasPadX;
    uniform sampler2D uEyeTex;
    uniform sampler2D uAtlas;

    void main() {
      vec2 cell = floor(gl_FragCoord.xy / uCellSize);
      vec2 cellUV = fract(gl_FragCoord.xy / uCellSize);

      vec3 col = texture2D(uEyeTex, (cell + 0.5) / uGridSize).rgb;

      float lum = clamp(dot(col, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
      float glyphIdx = floor(clamp(lum, 0.0, 0.999) * uGlyphCount);
      float localU = mix(uAtlasPadX, 1.0 - uAtlasPadX, cellUV.x);
      vec2 atlasUV = vec2((glyphIdx + localU) / uGlyphCount, 1.0 - cellUV.y);
      float glyphMask = texture2D(uAtlas, atlasUV).r;

      vec3 bg = vec3(0.016, 0.016, 0.024) + col * 0.16;
      vec3 boosted = col * 1.48;
      gl_FragColor = vec4(mix(bg, boosted, glyphMask), 1.0);
    }
  `;

  function compileShader(type, source) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error("Shader compile error:", gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function createProgram(vsSource, fsSource) {
    const vs = compileShader(gl.VERTEX_SHADER, vsSource);
    const fs = compileShader(gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) return null;
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.error("Program link error:", gl.getProgramInfoLog(p));
      return null;
    }
    return p;
  }

  const eyeProg = createProgram(vertSrc, eyeFragSrc);
  const asciiProg = createProgram(vertSrc, asciiFragSrc);
  if (!eyeProg || !asciiProg) {
    initCanvas2DFallback();
    return;
  }

  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  const eyePosLoc = gl.getAttribLocation(eyeProg, "aPos");
  const asciiPosLoc = gl.getAttribLocation(asciiProg, "aPos");

  const GW = 24;
  const GH = 36;
  let glyphCount = CANDIDATE_GLYPHS.length;
  let atlasTex = null;

  function sortGlyphsByDensity() {
    const probe = document.createElement("canvas");
    probe.width = GW;
    probe.height = GH;
    const pCtx = probe.getContext("2d", { willReadFrequently: true });
    pCtx.font = "700 28px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    pCtx.textAlign = "center";
    pCtx.textBaseline = "middle";

    const scored = [];
    const seen = new Set();
    for (const ch of CANDIDATE_GLYPHS) {
      if (seen.has(ch)) continue;
      seen.add(ch);
      pCtx.fillStyle = "#000000";
      pCtx.fillRect(0, 0, GW, GH);
      pCtx.fillStyle = "#ffffff";
      pCtx.fillText(ch, GW * 0.5, GH * 0.52);

      const data = pCtx.getImageData(0, 0, GW, GH).data;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += data[i];
      scored.push({ ch, density: sum });
    }

    scored.sort((a, b) => a.density - b.density);
    return scored.map((item) => item.ch);
  }

  function buildGlyphAtlas() {
    const sorted = sortGlyphsByDensity();
    glyphCount = sorted.length;

    const atlasCanvas = document.createElement("canvas");
    atlasCanvas.width = glyphCount * GW;
    atlasCanvas.height = GH;
    const aCtx = atlasCanvas.getContext("2d");

    aCtx.fillStyle = "#000000";
    aCtx.fillRect(0, 0, atlasCanvas.width, atlasCanvas.height);

    aCtx.fillStyle = "#ffffff";
    aCtx.font = "700 28px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    aCtx.textAlign = "center";
    aCtx.textBaseline = "middle";

    for (let i = 0; i < glyphCount; i++) {
      aCtx.fillText(sorted[i], i * GW + GW * 0.5, GH * 0.52);
    }

    if (atlasTex) gl.deleteTexture(atlasTex);
    atlasTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  buildGlyphAtlas();

  // Pass 1 uniforms
  const eRes = gl.getUniformLocation(eyeProg, "uResolution");
  const eCell = gl.getUniformLocation(eyeProg, "uCellSize");
  const eLook = gl.getUniformLocation(eyeProg, "uLook");
  const eOpen = gl.getUniformLocation(eyeProg, "uOpen");
  const eTime = gl.getUniformLocation(eyeProg, "uTime");
  const ePupil = gl.getUniformLocation(eyeProg, "uPupilPulse");
  const ePulseTime = gl.getUniformLocation(eyeProg, "uPulseTime");
  const ePulseOrigin = gl.getUniformLocation(eyeProg, "uPulseOrigin");
  const eIrisCore = gl.getUniformLocation(eyeProg, "uIrisCore");
  const eIrisMid = gl.getUniformLocation(eyeProg, "uIrisMid");
  const eIrisEdge = gl.getUniformLocation(eyeProg, "uIrisEdge");
  const eAmberRing = gl.getUniformLocation(eyeProg, "uAmberRing");
  const eAura = gl.getUniformLocation(eyeProg, "uAura");
  const eSkin = gl.getUniformLocation(eyeProg, "uSkin");
  const eSclera = gl.getUniformLocation(eyeProg, "uSclera");
  const eVein = gl.getUniformLocation(eyeProg, "uVein");

  // Pass 2 uniforms
  const aCell = gl.getUniformLocation(asciiProg, "uCellSize");
  const aGrid = gl.getUniformLocation(asciiProg, "uGridSize");
  const aGlyphCount = gl.getUniformLocation(asciiProg, "uGlyphCount");
  const aAtlasPadX = gl.getUniformLocation(asciiProg, "uAtlasPadX");
  const aEyeTex = gl.getUniformLocation(asciiProg, "uEyeTex");
  const aAtlas = gl.getUniformLocation(asciiProg, "uAtlas");

  gl.useProgram(asciiProg);
  gl.uniform1i(aEyeTex, 0);
  gl.uniform1i(aAtlas, 1);
  gl.uniform1f(aGlyphCount, glyphCount);
  gl.uniform1f(aAtlasPadX, 1.5 / GW);

  // Offscreen FBO (1 pixel per ASCII cell)
  let eyeFbo = gl.createFramebuffer();
  let eyeTex = gl.createTexture();
  let gridW = 1;
  let gridH = 1;
  let cellW = 4;
  let cellH = 6;
  let width = 0;
  let height = 0;
  let dpr = 1;

  function setupFbo(gw, gh) {
    gl.bindTexture(gl.TEXTURE_2D, eyeTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gw, gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindFramebuffer(gl.FRAMEBUFFER, eyeFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, eyeTex, 0);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return complete;
  }

  let fboReady = true;

  function resize() {
    const maxDpr = isSoftwareGL ? 1 : 1.5;
    dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    const isMobile = width < 640;
    let rawCw;
    if (isSoftwareGL) {
      rawCw = (isMobile ? Math.max(4.5, width / 80) : Math.max(5.5, width / 240)) * dpr;
    } else {
      rawCw =
        (isMobile
          ? Math.max(3.2, Math.min(4.0, width / 110))
          : Math.max(3.6, Math.min(4.8, width / 380))) * dpr;
    }
    cellW = Math.max(4, Math.round(rawCw));
    cellH = Math.max(6, Math.round(cellW * 1.48));
    gridW = Math.max(1, Math.ceil(canvas.width / cellW));
    gridH = Math.max(1, Math.ceil(canvas.height / cellH));

    fboReady = setupFbo(gridW, gridH);
    if (!fboReady) {
      initCanvas2DFallback();
      return;
    }

    gl.useProgram(eyeProg);
    gl.uniform2f(eRes, canvas.width, canvas.height);
    gl.uniform2f(eCell, cellW, cellH);

    gl.useProgram(asciiProg);
    gl.uniform2f(aCell, cellW, cellH);
    gl.uniform2f(aGrid, gridW, gridH);
  }

  function uploadColors() {
    gl.uniform3fv(eIrisCore, displayColors.irisCore);
    gl.uniform3fv(eIrisMid, displayColors.irisMid);
    gl.uniform3fv(eIrisEdge, displayColors.irisEdge);
    gl.uniform3fv(eAmberRing, displayColors.amberRing);
    gl.uniform3fv(eAura, displayColors.aura);
    gl.uniform3fv(eSkin, displayColors.skin);
    gl.uniform3fv(eSclera, displayColors.sclera);
    gl.uniform3fv(eVein, displayColors.vein);
  }

  let lastTime = 0;
  let elapsed = 0;
  let contextLost = false;

  function tick(now) {
    if (contextLost || !fboReady) return;
    if (document.hidden) {
      lastTime = 0;
      requestAnimationFrame(tick);
      return;
    }

    if (!lastTime) lastTime = now;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    if (motionEnabled) elapsed += dt;

    updateEyeState(dt, elapsed);
    updateReticle();
    updateHud(now);

    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);

    // Pass 1: render eye at exact cell grid resolution (1px per ASCII glyph!)
    gl.bindFramebuffer(gl.FRAMEBUFFER, eyeFbo);
    gl.viewport(0, 0, gridW, gridH);
    gl.useProgram(eyeProg);
    gl.enableVertexAttribArray(eyePosLoc);
    gl.vertexAttribPointer(eyePosLoc, 2, gl.FLOAT, false, 0, 0);

    uploadColors();
    gl.uniform2f(eLook, eye.lookX, eye.lookY);
    gl.uniform1f(eOpen, eye.openness);
    gl.uniform1f(eTime, elapsed);
    gl.uniform1f(ePupil, eye.pupilPulse);
    gl.uniform1f(ePulseTime, eye.pulseTime);
    gl.uniform2f(ePulseOrigin, eye.pulseOriginX, eye.pulseOriginY);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Pass 2: composite crisp microscopic ASCII glyphs at full native resolution
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(asciiProg);
    gl.enableVertexAttribArray(asciiPosLoc);
    gl.vertexAttribPointer(asciiPosLoc, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, eyeTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    requestAnimationFrame(tick);
  }

  function aimAt(clientX, clientY) {
    eye.lastInteract = elapsed;
    const centerRatioY = width < height ? 0.51 : 0.53;
    const dx = clientX - width * 0.5;
    const dy = -(clientY - height * centerRatioY);
    const norm = Math.max(Math.min(width, height) * 0.44, Math.hypot(dx, dy));
    eye.targetX = Math.max(-1, Math.min(1, dx / norm));
    eye.targetY = Math.max(-1, Math.min(1, dy / norm));
  }

  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    contextLost = true;
  });

  bindGlobalEvents(aimAt);
  window.addEventListener("resize", resize);

  syncThemeUI(currentTheme);
  syncMotionUI();
  resize();
  requestAnimationFrame(tick);
})();
