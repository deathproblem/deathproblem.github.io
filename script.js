(() => {
  const canvas = document.getElementById("eyeCanvas");
  const motionBtn = document.getElementById("motionBtn");
  const tiktokBtn = document.getElementById("tiktokBtn");
  const toastEl = document.getElementById("toast");
  const themeButtons = Array.from(document.querySelectorAll("[data-theme]"));

  // Candidate glyphs — sorted automatically by real measured pixel density
  // to guarantee smooth, banding-free shading in the browser's monospace font.
  const CANDIDATE_GLYPHS = " .'`^\",:;!i><~+_-?/|\\()[]{}1tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";

  const THEMES = {
    crimson: {
      irisCore: [0.96, 0.25, 0.27],
      irisMid: [0.68, 0.08, 0.14],
      irisEdge: [0.16, 0.02, 0.04],
      amberRing: [0.96, 0.46, 0.18],
      skin: [0.69, 0.58, 0.56],
      sclera: [0.96, 0.92, 0.9],
      vein: [0.78, 0.18, 0.24],
    },
    silver: {
      irisCore: [0.8, 0.88, 0.98],
      irisMid: [0.42, 0.52, 0.66],
      irisEdge: [0.11, 0.15, 0.22],
      amberRing: [0.88, 0.84, 0.76],
      skin: [0.65, 0.63, 0.65],
      sclera: [0.95, 0.96, 0.99],
      vein: [0.58, 0.48, 0.54],
    },
    violet: {
      irisCore: [0.78, 0.46, 1.0],
      irisMid: [0.45, 0.16, 0.8],
      irisEdge: [0.13, 0.04, 0.28],
      amberRing: [0.94, 0.56, 0.96],
      skin: [0.65, 0.57, 0.68],
      sclera: [0.95, 0.92, 0.99],
      vein: [0.66, 0.26, 0.8],
    },
  };

  const THEME_ORDER = ["crimson", "silver", "violet"];
  const COLOR_KEYS = ["irisCore", "irisMid", "irisEdge", "amberRing", "skin", "sclera", "vein"];

  function loadStoredTheme() {
    try {
      const saved = window.localStorage.getItem("dp-theme");
      if (saved && THEMES[saved]) return saved;
    } catch {
      // Ignore storage access issues
    }
    return "crimson";
  }

  function saveTheme(name) {
    try {
      window.localStorage.setItem("dp-theme", name);
    } catch {
      // Ignore storage access issues
    }
  }

  function cloneTheme(t) {
    const out = {};
    for (const k of COLOR_KEYS) {
      out[k] = t[k].slice();
    }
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
    pupilPulse: 0,
    blinkDilate: 0,
  };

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
    currentTheme = name;
    syncThemeUI(name);
    saveTheme(name);
  }

  function triggerBlink() {
    if (!eye.isBlinking) {
      eye.isBlinking = true;
      eye.blinkProgress = 0;
    }
  }

  function updateEyeState(dt, elapsed) {
    // Smoothly crossfade theme colors even if motion is off
    const targetPalette = THEMES[currentTheme];
    const colorBlend = Math.min(1, dt * 8.5);
    for (const k of COLOR_KEYS) {
      const cur = displayColors[k];
      const tgt = targetPalette[k];
      cur[0] += (tgt[0] - cur[0]) * colorBlend;
      cur[1] += (tgt[1] - cur[1]) * colorBlend;
      cur[2] += (tgt[2] - cur[2]) * colorBlend;
    }

    if (!motionEnabled) return;

    // Idle autonomous glancing when no cursor/touch input (great for mobile)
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

    // Tiny natural micro-saccades
    eye.saccadeTimer -= dt;
    if (eye.saccadeTimer <= 0) {
      eye.saccadeX = (Math.random() - 0.5) * 0.016;
      eye.saccadeY = (Math.random() - 0.5) * 0.012;
      eye.saccadeTimer = 0.45 + Math.random() * 1.3;
    }

    // Silky spring-damper cursor tracking
    const stiffness = 68;
    const damping = 13.5;
    const ax = (eye.targetX + eye.saccadeX - eye.lookX) * stiffness - eye.velX * damping;
    const ay = (eye.targetY + eye.saccadeY - eye.lookY) * stiffness - eye.velY * damping;
    eye.velX += ax * dt;
    eye.velY += ay * dt;
    eye.lookX += eye.velX * dt;
    eye.lookY += eye.velY * dt;

    // Subtle pupil dilation (breathing + slight expansion when looking toward darker edges or blinking)
    eye.blinkDilate = Math.max(0, eye.blinkDilate - dt * 0.04);
    const gazeDist = Math.min(1, Math.hypot(eye.lookX, eye.lookY));
    eye.pupilPulse =
      Math.sin(elapsed * 1.3) * 0.008 +
      Math.sin(elapsed * 2.9) * 0.003 +
      gazeDist * 0.009 +
      eye.blinkDilate;

    // Smooth human blink curve
    if (!eye.isBlinking) {
      eye.blinkTimer -= dt;
      if (eye.blinkTimer <= 0) {
        eye.isBlinking = true;
        eye.blinkProgress = 0;
        eye.doubleBlink = Math.random() < 0.24;
      }
      eye.openness = 1;
    } else {
      eye.blinkProgress += dt * 3.5;
      if (eye.blinkProgress >= 1) {
        if (eye.doubleBlink) {
          eye.doubleBlink = false;
          eye.blinkProgress = 0;
        } else {
          eye.isBlinking = false;
          eye.blinkProgress = 0;
          eye.openness = 1;
          eye.blinkDilate = 0.014;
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

  // Fallback 2D renderer in case WebGL is unavailable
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

      ctx.fillStyle = "#050507";
      ctx.fillRect(0, 0, w, h);

      const scale = Math.min(w * 0.42, h * 0.62);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const open = Math.max(0.05, eye.openness);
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

      ctx.fillStyle = "#050507";
      ctx.beginPath();
      ctx.arc(ix, iy, scale * (0.106 + eye.pupilPulse), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(255,255,255,0.9)";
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

  function bindGlobalEvents(aimFn) {
    window.addEventListener("pointermove", (e) => {
      aimFn(e.clientX, e.clientY);
    });

    document.documentElement.addEventListener("mouseleave", () => {
      eye.targetX = 0;
      eye.targetY = 0;
    });

    canvas.addEventListener("pointerdown", (e) => {
      aimFn(e.clientX, e.clientY);
      triggerBlink();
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
        triggerBlink();
      } else if (e.key === "1" || e.key === "2" || e.key === "3") {
        setTheme(THEME_ORDER[Number(e.key) - 1]);
      } else if (e.key === "m" || e.key === "M" || e.key === "ь" || e.key === "Ь") {
        motionEnabled = !motionEnabled;
        syncMotionUI();
      }
    });
  }

  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    powerPreference: "high-performance",
  });

  if (!gl) {
    initCanvas2DFallback();
    return;
  }

  const vertSrc = `
    attribute vec2 aPos;
    void main() {
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const fragSrc = `
    precision highp float;

    uniform vec2 uResolution;
    uniform vec2 uCellSize;
    uniform vec2 uLook;
    uniform float uOpen;
    uniform float uTime;
    uniform float uPupilPulse;
    uniform float uGlyphCount;
    uniform float uAtlasPadX;
    uniform sampler2D uAtlas;

    uniform vec3 uIrisCore;
    uniform vec3 uIrisMid;
    uniform vec3 uIrisEdge;
    uniform vec3 uAmberRing;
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
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p *= 2.04;
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec2 cell = floor(gl_FragCoord.xy / uCellSize);
      vec2 cellUV = fract(gl_FragCoord.xy / uCellSize);
      vec2 centerPx = (cell + 0.5) * uCellSize;

      // Normalized coordinates centered on eye (y positive = UP)
      // On portrait phones, enlarge horizontally so the eye fills the screen cleanly
      float isPortrait = step(uResolution.x, uResolution.y);
      float scale = mix(
        min(uResolution.x * 0.42, uResolution.y * 0.68),
        uResolution.x * 0.56,
        isPortrait
      );
      float centerY = mix(0.47, 0.49, isPortrait);
      vec2 p = (centerPx - uResolution * vec2(0.5, centerY)) / scale;

      // Subtle micro-grain skin texture
      float skinGrain = fbm(p * 34.0);

      // Human almond eyelid contour (asymmetric: inner tear duct on left)
      float eyeHalfW = 0.88;
      float ax = clamp(abs(p.x) / eyeHalfW, 0.0, 1.0);
      float arch = pow(max(0.0, 1.0 - ax * ax), 0.72);
      float innerDip = p.x < 0.0
        ? -0.028 * smoothstep(0.0, -0.88, p.x)
        : 0.018 * smoothstep(0.0, 0.88, p.x);

      // Upper lid sweeps down ~84% during blink; lower rises ~16%
      float openU = 0.345 * (0.04 + 0.96 * uOpen) - (1.0 - uOpen) * 0.11;
      float openL = 0.285 * (0.16 + 0.84 * uOpen);

      // Slight peak slightly left of center like a real upper eyelid
      float peakT = (p.x + 0.08) * 1.4;
      float peakShift = exp(-(peakT * peakT)) * 0.032 * uOpen;
      float upperLid = arch * openU + peakShift + innerDip;
      float lowerLid = -arch * openL + innerDip * 0.5;

      // Soft skin orbital background
      float socketDist = length(vec2(p.x * 0.68, (p.y - 0.06) * 1.15));
      float socketFade = 1.0 - smoothstep(0.45, 1.25, socketDist);

      // Base skin shading (brow bone lit from top-left, crease dark, tear trough shadowed)
      float creaseY = upperLid + 0.115 * arch + 0.015;
      float creaseT = (p.y - creaseY) / 0.022;
      float creaseDark = 1.0 - 0.64 * exp(-(creaseT * creaseT)) * smoothstep(0.95, 0.2, abs(p.x));

      float browBone = smoothstep(creaseY, creaseY + 0.14, p.y) * (1.0 - smoothstep(creaseY + 0.14, creaseY + 0.36, p.y));
      float underT = (p.y - (lowerLid - 0.09)) / 0.075;
      float underShadow = 1.0 - 0.44 * exp(-(underT * underT)) * smoothstep(0.85, 0.1, abs(p.x));

      // Subtle directional face lighting from top-left
      float faceLight = 0.56 + 0.44 * clamp(0.4 - p.x * 0.25 + p.y * 0.55, 0.0, 1.0);
      vec3 skinCol = uSkin * (0.28 + 0.42 * browBone + 0.12 * skinGrain) * creaseDark * underShadow * faceLight;

      // Soft lower eyelid rim thickness highlight
      float rimT = abs(p.y - (lowerLid - 0.014)) / 0.012;
      float lowerMarginRim = exp(-(rimT * rimT)) * smoothstep(0.82, 0.2, abs(p.x));
      skinCol += uSkin * 0.16 * lowerMarginRim;

      // Arched realistic eyebrow
      float browY = 0.52 + 0.09 * cos(p.x * 1.55) - (p.x > 0.15 ? (p.x - 0.15) * 0.17 : 0.0);
      float browThick = 0.08 * (1.0 - smoothstep(0.48, 1.08, abs(p.x)));
      float browD = abs(p.y - browY);
      if (browD < browThick && abs(p.x) < 1.06) {
        float hairAngle = p.x * 78.0 - p.y * 36.0;
        float hairs = fbm(vec2(hairAngle, p.y * 12.0));
        float browMask = (1.0 - browD / max(0.001, browThick)) * smoothstep(0.32, 0.72, hairs);
        skinCol = mix(skinCol, uSkin * 0.14, browMask * 0.86);
      }

      vec3 col = skinCol * socketFade;

      // Inside eyeball aperture
      bool inAperture = p.y < upperLid && p.y > lowerLid && abs(p.x) < eyeHalfW;
      if (inAperture && uOpen > 0.03) {
        // Recessed iris vs front glossy cornea (3D parallax!)
        vec2 irisCenter = uLook * vec2(0.24, 0.12);
        vec2 corneaCenter = uLook * vec2(0.285, 0.145);
        vec2 d = p - irisCenter;
        float dist = length(d);
        float irisR = 0.275;
        float pupilR = 0.105 + uPupilPulse;

        // 3D sphere shading on eyeball
        float z = sqrt(max(0.0, 1.0 - clamp(p.x * p.x * 0.58 + p.y * p.y * 1.25, 0.0, 1.0)));
        vec3 nrm = normalize(vec3(p.x * 0.65, p.y * 1.05, z));
        vec3 lightDir = normalize(vec3(-0.45, 0.55, 0.7));
        float diffuse = clamp(dot(nrm, lightDir), 0.0, 1.0);

        // Cast shadows from upper and lower eyelids onto eyeball
        float upperShadow = smoothstep(upperLid, upperLid - 0.135, p.y);
        float lowerRimAO = smoothstep(lowerLid, lowerLid + 0.045, p.y);
        float eyeAO = (0.3 + 0.7 * upperShadow) * (0.72 + 0.28 * lowerRimAO);

        // Sclera base + organic fine veins near corners
        float veinN1 = abs(fbm(vec2(p.x * 9.0, p.y * 14.0 + fbm(p * 12.0) * 1.4)) - 0.5);
        float veinLine = smoothstep(0.032, 0.004, veinN1);
        float cornerMask = smoothstep(0.24, 0.85, abs(p.x));
        vec3 eyeCol = mix(uSclera, uVein, veinLine * cornerMask * 0.58);

        // Warm pink tear duct (caruncle) at far inner left corner
        float caruncle = smoothstep(-0.68, -0.82, p.x);
        vec3 caruncleCol = mix(uVein, uSkin, 0.35) * (0.75 + 0.35 * skinGrain);
        eyeCol = mix(eyeCol, caruncleCol, caruncle * 0.86);

        // Soft ambient shadow ring just outside iris
        float irisAO = 1.0 - 0.3 * smoothstep(irisR + 0.048, irisR, dist);
        eyeCol *= (0.45 + 0.55 * diffuse) * eyeAO * irisAO;

        // Moist tear meniscus waterline along lower eyelid edge
        float waterline = 1.0 - smoothstep(0.0, 0.022, p.y - lowerLid);
        float meniscusSpec = (1.0 - smoothstep(0.0, 0.01, p.y - lowerLid)) * (0.7 + 0.3 * sin(p.x * 16.0 + uTime * 1.2));
        eyeCol = mix(eyeCol, uSclera * 1.08, waterline * 0.56 * smoothstep(0.84, 0.26, abs(p.x)));
        eyeCol += vec3(0.22) * meniscusSpec * smoothstep(0.65, 0.0, abs(p.x - irisCenter.x));

        // Photorealistic Iris
        if (dist < irisR + 0.012) {
          float angle = atan(d.y, d.x);
          float rNorm = clamp((dist - pupilR) / (irisR - pupilR), 0.0, 1.0);

          // Multi-layer radial stroma fibers
          float f1 = fbm(vec2(angle * 16.0, rNorm * 4.5));
          float f2 = fbm(vec2(angle * 34.0 + 3.1, rNorm * 8.0));
          float radialLines = 0.55 * sin(angle * 56.0 + f1 * 3.6) + 0.45 * sin(angle * 98.0 - f2 * 2.6);
          float fibers = clamp(0.45 + 0.35 * f1 + 0.25 * radialLines, 0.0, 1.0);

          // Fuchs' crypts (dark organic pits in middle ring)
          float crypt = smoothstep(0.58, 0.78, fbm(vec2(angle * 9.0, rNorm * 6.0))) *
                        smoothstep(0.12, 0.25, rNorm) * (1.0 - smoothstep(0.6, 0.85, rNorm));

          // Collarette jagged inner ring
          float colT = (rNorm - (0.24 + 0.07 * f1)) / 0.07;
          float collarette = exp(-(colT * colT));

          // Blend iris colors biologically: inner amber/core -> mid -> dark limbal edge
          vec3 irisCol = mix(uIrisCore, uIrisMid, smoothstep(0.08, 0.58, rNorm));
          irisCol = mix(irisCol, uAmberRing, collarette * 0.46);
          irisCol = mix(irisCol, uIrisEdge, smoothstep(0.68, 0.98, rNorm));

          // Dark outer limbal ring
          float limbus = 1.0 - 0.8 * smoothstep(0.84, 1.0, rNorm);

          // Concave iris bowl lighting (opposite side of top-left key light glows warmer/brighter)
          float bowlLight = 0.65 + 0.88 * clamp(dot(normalize(d + vec2(0.0001)), vec2(0.58, -0.68)), 0.0, 1.0);

          // Subtle living shimmer
          float irisLife = 0.96 + 0.04 * sin(uTime * 1.1 + angle * 2.0);

          irisCol *= (0.48 + 0.84 * fibers) * (1.0 - 0.56 * crypt) * limbus * bowlLight * irisLife;
          irisCol *= (0.34 + 0.66 * upperShadow);

          // Soft anti-aliased pupil
          float pupilMask = 1.0 - smoothstep(pupilR - 0.012, pupilR + 0.014, dist);
          irisCol = mix(irisCol, vec3(0.014, 0.014, 0.02), pupilMask);

          // Soft blend of iris edge into sclera
          float irisAlpha = 1.0 - smoothstep(irisR - 0.012, irisR + 0.012, dist);
          eyeCol = mix(eyeCol, irisCol, irisAlpha);
        }

        // Glossy wet corneal catchlights with subtle front-surface parallax
        vec2 winPos = p - (corneaCenter + vec2(-0.088, 0.082));
        float winDist = max(abs(winPos.x) - 0.043, abs(winPos.y) - 0.032);
        float winMask = 1.0 - smoothstep(0.0, 0.01, winDist);
        float mullion = 1.0 - 0.45 * (1.0 - smoothstep(0.002, 0.007, min(abs(winPos.x), abs(winPos.y))));
        float catchShimmer = 0.94 + 0.06 * sin(uTime * 2.1);
        eyeCol = mix(eyeCol, vec3(1.0), winMask * mullion * 0.96 * catchShimmer);

        float secSpec = 1.0 - smoothstep(0.01, 0.024, length(p - (corneaCenter + vec2(0.082, -0.072))));
        eyeCol = mix(eyeCol, vec3(0.95, 0.97, 1.0), secSpec * 0.72);

        col = eyeCol;
      }

      // Crisp dark upper lash line & curved tapered upper eyelashes
      float distU = p.y - upperLid;
      if (abs(p.x) < eyeHalfW + 0.04) {
        float lashT = distU / 0.016;
        float lashLine = exp(-(lashT * lashT));
        col *= 1.0 - 0.86 * lashLine;

        // Two-layer curved eyelashes fanning outward (longer on outer right temple)
        float lashLen = 0.088 + 0.068 * smoothstep(-0.3, 0.78, p.x);
        if (distU > -0.005 && distU < lashLen && uOpen > 0.14) {
          float t = distU / lashLen;
          float curve = t * t * (p.x > 0.0 ? 0.082 : -0.042);
          float clump = fbm(vec2(p.x * 20.0, 1.0)) * 2.2;
          float lFreq1 = sin((p.x - curve) * 114.0 + clump);
          float lFreq2 = sin((p.x - curve * 0.78) * 158.0 - clump * 0.8);
          float lashMask = max(
            smoothstep(0.55 + t * 0.3, 0.88, lFreq1),
            smoothstep(0.72 + t * 0.2, 0.95, lFreq2) * 0.75
          ) * (1.0 - t * 0.8);
          col = mix(col, vec3(0.018, 0.018, 0.022), lashMask * 0.92);
        }

        // Delicate lower eyelashes
        float distL = lowerLid - p.y;
        float lowerLen = 0.056;
        if (distL > 0.0 && distL < lowerLen && abs(p.x) < 0.78 && uOpen > 0.2) {
          float tl = distL / lowerLen;
          float llFreq = sin((p.x + tl * 0.02) * 124.0);
          float llMask = smoothstep(0.72 + tl * 0.18, 0.94, llFreq) * (1.0 - tl);
          col = mix(col, vec3(0.028, 0.028, 0.032), llMask * 0.65);
        }
      }

      // Vignette fade at screen edges
      float vig = 1.0 - smoothstep(0.55, 1.38, length(p * vec2(0.72, 1.0)));
      col *= vig;

      // Map photorealistic luminance -> density-sorted microscopic glyph (zero bleed)
      float lum = clamp(dot(col, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
      float glyphIdx = floor(clamp(lum, 0.0, 0.999) * uGlyphCount);
      float localU = mix(uAtlasPadX, 1.0 - uAtlasPadX, cellUV.x);
      vec2 atlasUV = vec2((glyphIdx + localU) / uGlyphCount, 1.0 - cellUV.y);
      float glyphMask = texture2D(uAtlas, atlasUV).r;

      // Deep dark ground with crisp microscopic colored symbols
      vec3 bg = vec3(0.018, 0.018, 0.026);
      vec3 boosted = col * 1.34;
      vec3 finalCol = mix(bg, boosted, glyphMask);

      gl_FragColor = vec4(finalCol, 1.0);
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

  const vertSh = compileShader(gl.VERTEX_SHADER, vertSrc);
  const fragSh = compileShader(gl.FRAGMENT_SHADER, fragSrc);
  if (!vertSh || !fragSh) {
    initCanvas2DFallback();
    return;
  }

  const prog = gl.createProgram();
  gl.attachShader(prog, vertSh);
  gl.attachShader(prog, fragSh);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error("Program link error:", gl.getProgramInfoLog(prog));
    initCanvas2DFallback();
    return;
  }
  gl.useProgram(prog);

  // Fullscreen quad
  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW
  );
  const aPos = gl.getAttribLocation(prog, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  // Measure real rendered density of each glyph & build a crisp padded atlas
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
      for (let i = 0; i < data.length; i += 4) {
        sum += data[i];
      }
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

  const uResolution = gl.getUniformLocation(prog, "uResolution");
  const uCellSize = gl.getUniformLocation(prog, "uCellSize");
  const uLook = gl.getUniformLocation(prog, "uLook");
  const uOpen = gl.getUniformLocation(prog, "uOpen");
  const uTime = gl.getUniformLocation(prog, "uTime");
  const uPupilPulse = gl.getUniformLocation(prog, "uPupilPulse");
  const uGlyphCount = gl.getUniformLocation(prog, "uGlyphCount");
  const uAtlasPadX = gl.getUniformLocation(prog, "uAtlasPadX");
  const uAtlas = gl.getUniformLocation(prog, "uAtlas");

  const uIrisCore = gl.getUniformLocation(prog, "uIrisCore");
  const uIrisMid = gl.getUniformLocation(prog, "uIrisMid");
  const uIrisEdge = gl.getUniformLocation(prog, "uIrisEdge");
  const uAmberRing = gl.getUniformLocation(prog, "uAmberRing");
  const uSkin = gl.getUniformLocation(prog, "uSkin");
  const uSclera = gl.getUniformLocation(prog, "uSclera");
  const uVein = gl.getUniformLocation(prog, "uVein");

  gl.uniform1i(uAtlas, 0);
  gl.uniform1f(uGlyphCount, glyphCount);
  gl.uniform1f(uAtlasPadX, 1.5 / GW);

  function uploadColors() {
    gl.uniform3fv(uIrisCore, displayColors.irisCore);
    gl.uniform3fv(uIrisMid, displayColors.irisMid);
    gl.uniform3fv(uIrisEdge, displayColors.irisEdge);
    gl.uniform3fv(uAmberRing, displayColors.amberRing);
    gl.uniform3fv(uSkin, displayColors.skin);
    gl.uniform3fv(uSclera, displayColors.sclera);
    gl.uniform3fv(uVein, displayColors.vein);
  }

  let width = 0;
  let height = 0;
  let dpr = 1;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);

    // Integer device-pixel cell sizes eliminate moire & keep glyphs razor sharp
    const isMobile = width < 640;
    const rawCw =
      (isMobile
        ? Math.max(3.2, Math.min(4.0, width / 110))
        : Math.max(3.6, Math.min(4.8, width / 380))) * dpr;
    const cw = Math.max(4, Math.round(rawCw));
    const ch = Math.max(6, Math.round(cw * 1.48));
    gl.uniform2f(uResolution, canvas.width, canvas.height);
    gl.uniform2f(uCellSize, cw, ch);
  }

  let lastTime = 0;
  let elapsed = 0;
  let contextLost = false;

  function tick(now) {
    if (contextLost) return;
    if (document.hidden) {
      lastTime = 0;
      requestAnimationFrame(tick);
      return;
    }

    if (!lastTime) lastTime = now;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    if (motionEnabled) {
      elapsed += dt;
    }

    updateEyeState(dt, elapsed);
    uploadColors();

    gl.uniform2f(uLook, eye.lookX, eye.lookY);
    gl.uniform1f(uOpen, eye.openness);
    gl.uniform1f(uTime, elapsed);
    gl.uniform1f(uPupilPulse, eye.pupilPulse);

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

  canvas.addEventListener("webglcontextrestored", () => {
    contextLost = false;
    buildGlyphAtlas();
    gl.uniform1i(uAtlas, 0);
    gl.uniform1f(uGlyphCount, glyphCount);
    gl.uniform1f(uAtlasPadX, 1.5 / GW);
    resize();
    lastTime = 0;
    requestAnimationFrame(tick);
  });

  bindGlobalEvents(aimAt);
  window.addEventListener("resize", resize);

  syncThemeUI(currentTheme);
  syncMotionUI();
  uploadColors();
  resize();
  requestAnimationFrame(tick);
})();
