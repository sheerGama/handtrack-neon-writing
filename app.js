(() => {
  const videoEl = document.getElementById("video");
  const skeletonCanvas = document.getElementById("skeletonCanvas");
  const drawCanvas = document.getElementById("drawCanvas");

  const skeletonCtx = skeletonCanvas.getContext("2d");
  const drawCtx = drawCanvas.getContext("2d");

  const lineWidthEl = document.getElementById("lineWidth");
  const lineWidthValEl = document.getElementById("lineWidthVal");
  const showSkeletonEl = document.getElementById("showSkeleton");

  // Drawing state
  let isDrawing = false;
  let lastSmoothed = null;

  // Eraser state
  let lastEraserSmoothed = null;

  // Simple low-pass smoothing factor:
  // Smaller => less smoothing (more responsive), bigger => smoother (more lag)
  const SMOOTHING_ALPHA = 0.35;

  // Neon style
  const INK_COLOR = "#ff0000";

  function dpr() {
    return Math.max(1, window.devicePixelRatio || 1);
  }

  function resizeCanvases() {
    const ratio = dpr();
    const w = Math.floor(window.innerWidth * ratio);
    const h = Math.floor(window.innerHeight * ratio);

    for (const c of [skeletonCanvas, drawCanvas]) {
      c.width = w;
      c.height = h;
      c.style.width = `${window.innerWidth}px`;
      c.style.height = `${window.innerHeight}px`;
    }

    configureDrawStyle();
  }

  function configureDrawStyle() {
    const lw = Number(lineWidthEl.value) * dpr();

    drawCtx.lineWidth = lw;
    drawCtx.lineJoin = "round";
    drawCtx.lineCap = "round";

    drawCtx.strokeStyle = INK_COLOR;
    drawCtx.shadowColor = "transparent";
    drawCtx.shadowBlur = 0;
  }

  // Coordinate mapping:
  // - MediaPipe landmarks are normalized in the input frame (0..1).
  // - The <video> is displayed with object-fit: cover (cropping may occur).
  // - The video is mirrored via CSS, so we mirror X to make drawing match what the user sees.
  function normalizedToCanvasXY(xNorm, yNorm) {
    const cw = drawCanvas.width;
    const ch = drawCanvas.height;

    const vw = videoEl.videoWidth || 1;
    const vh = videoEl.videoHeight || 1;

    // Match CSS object-fit: cover
    const scale = Math.max(cw / vw, ch / vh);
    const dw = vw * scale;
    const dh = vh * scale;

    const offsetX = (cw - dw) / 2;
    const offsetY = (ch - dh) / 2;

    let x = xNorm * dw + offsetX;
    const y = yNorm * dh + offsetY;

    // Mirror X to match selfie video
    x = cw - x;

    return { x, y };
  }

  function isFingerExtended(landmarks, tip, pip) {
    return landmarks[tip].y < landmarks[pip].y;
  }

  function isIndexOnlyPose(landmarks) {
    const indexUp = isFingerExtended(landmarks, 8, 6);
    const middleUp = isFingerExtended(landmarks, 12, 10);
    const ringUp = isFingerExtended(landmarks, 16, 14);
    const pinkyUp = isFingerExtended(landmarks, 20, 18);

    return indexUp && !middleUp && !ringUp && !pinkyUp;
  }

  function distanceNorm(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function isThumbOpen(landmarks) {
    const thumbTip = landmarks[4];
    const thumbIp = landmarks[3];
    const indexMcp = landmarks[5];

    // Robust-ish heuristic in normalized coords:
    // - If thumb tip separates horizontally from thumb IP
    // - OR if thumb tip is far from index MCP
    const horizontalSep = Math.abs(thumbTip.x - thumbIp.x);
    const thumbToIndexMcp = distanceNorm(thumbTip, indexMcp);

    return horizontalSep > 0.04 || thumbToIndexMcp > 0.16;
  }

  function isWritingPose(landmarks) {
    const indexUp = isFingerExtended(landmarks, 8, 6);
    const middleUp = isFingerExtended(landmarks, 12, 10);
    const ringUp = isFingerExtended(landmarks, 16, 14);
    const pinkyUp = isFingerExtended(landmarks, 20, 18);

    const thumbOpen = isThumbOpen(landmarks);
    const thumbClosed = !thumbOpen;

    return indexUp && thumbClosed && !middleUp && !ringUp && !pinkyUp;
  }

  // Smoothing (low-pass filter)
  function smoothPoint(pt) {
    if (!lastSmoothed) {
      lastSmoothed = { x: pt.x, y: pt.y };
      return lastSmoothed;
    }

    lastSmoothed.x = lastSmoothed.x + (pt.x - lastSmoothed.x) * SMOOTHING_ALPHA;
    lastSmoothed.y = lastSmoothed.y + (pt.y - lastSmoothed.y) * SMOOTHING_ALPHA;
    return lastSmoothed;
  }

  function drawHandSkeleton(mappedPoints) {
    if (!showSkeletonEl.checked) return;

    const ratio = dpr();

    // Lines
    skeletonCtx.save();
    skeletonCtx.lineWidth = 2 * ratio;
    skeletonCtx.strokeStyle = "rgba(120, 220, 255, 0.85)";
    skeletonCtx.shadowColor = "rgba(120, 220, 255, 0.6)";
    skeletonCtx.shadowBlur = 10 * ratio;

    skeletonCtx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      const p1 = mappedPoints[a];
      const p2 = mappedPoints[b];
      if (!p1 || !p2) continue;
      skeletonCtx.moveTo(p1.x, p1.y);
      skeletonCtx.lineTo(p2.x, p2.y);
    }
    skeletonCtx.stroke();
    skeletonCtx.restore();

    // Points
    skeletonCtx.save();
    skeletonCtx.fillStyle = "rgba(255, 255, 255, 0.95)";
    skeletonCtx.shadowColor = "rgba(255, 255, 255, 0.7)";
    skeletonCtx.shadowBlur = 8 * ratio;

    for (let i = 0; i < mappedPoints.length; i++) {
      const p = mappedPoints[i];
      if (!p) continue;
      const r = i === 8 ? 7 * ratio : 4 * ratio;
      skeletonCtx.beginPath();
      skeletonCtx.arc(p.x, p.y, r, 0, Math.PI * 2);
      skeletonCtx.fill();
    }

    skeletonCtx.restore();
  }

  function clearDrawing() {
    drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
  }

  function smoothEraserPoint(pt) {
    if (!lastEraserSmoothed) {
      lastEraserSmoothed = { x: pt.x, y: pt.y };
      return lastEraserSmoothed;
    }

    lastEraserSmoothed.x = lastEraserSmoothed.x + (pt.x - lastEraserSmoothed.x) * SMOOTHING_ALPHA;
    lastEraserSmoothed.y = lastEraserSmoothed.y + (pt.y - lastEraserSmoothed.y) * SMOOTHING_ALPHA;
    return lastEraserSmoothed;
  }

  function getPalmCenterNormalized(landmarks) {
    // Average of palm-ish points for a stable center: [0, 5, 9, 13, 17]
    const idx = [0, 5, 9, 13, 17];
    let x = 0;
    let y = 0;
    for (const i of idx) {
      x += landmarks[i].x;
      y += landmarks[i].y;
    }
    return { x: x / idx.length, y: y / idx.length };
  }

  function distancePx(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function eraseAt(x, y, radius) {
    drawCtx.save();
    drawCtx.globalCompositeOperation = "destination-out";
    drawCtx.beginPath();
    drawCtx.arc(x, y, radius, 0, Math.PI * 2);
    drawCtx.fill();
    drawCtx.restore();
  }

  // Open palm detection:
  // All five fingers extended => treat as open palm.
  // Rules are based on landmark relative positions in normalized space.
  function isOpenPalm(landmarks) {
    const indexExtended = landmarks[8].y < landmarks[6].y;
    const middleExtended = landmarks[12].y < landmarks[10].y;
    const ringExtended = landmarks[16].y < landmarks[14].y;
    const pinkyExtended = landmarks[20].y < landmarks[18].y;

    // Thumb is trickier due to rotation; use either horizontal separation or upward orientation.
    const thumbExtended = Math.abs(landmarks[4].x - landmarks[3].x) > 0.04 || landmarks[4].y < landmarks[3].y;

    return indexExtended && middleExtended && ringExtended && pinkyExtended && thumbExtended;
  }

  // MediaPipe Hands
  const hands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
  });

  hands.setOptions({
    maxNumHands: 1,
    modelComplexity: 1,
    minDetectionConfidence: 0.6,
    minTrackingConfidence: 0.6,
  });

  hands.onResults((results) => {
    // Skeleton canvas is cleared every frame; drawing canvas is persistent.
    skeletonCtx.clearRect(0, 0, skeletonCanvas.width, skeletonCanvas.height);

    const landmarks = results.multiHandLandmarks?.[0];

    // Safe handling when no hand is detected
    if (!landmarks) {
      isDrawing = false;
      lastSmoothed = null;
      return;
    }

    // Map landmarks to canvas pixels (matching mirrored, object-fit: cover)
    const mapped = landmarks.map((lm) => normalizedToCanvasXY(lm.x, lm.y));

    drawHandSkeleton(mapped);

    const openPalm = isOpenPalm(landmarks);
    const writingPose = isWritingPose(landmarks);
    const wasDrawing = isDrawing;

    // Priority:
    // - open palm => eraser ON, drawing OFF
    // - else if writing pose => drawing ON
    // - else => both OFF
    const isErasing = openPalm;
    isDrawing = !isErasing && writingPose;

    if (!isDrawing) {
      // Break stroke when drawing turns off so it doesn't connect across gaps
      lastSmoothed = null;
    }
    if (!isErasing) {
      lastEraserSmoothed = null;
    }

    if (isErasing) {
      // Reset drawing smoothing when switching into eraser mode.
      if (wasDrawing) lastSmoothed = null;

      const palmCenterNorm = getPalmCenterNormalized(landmarks);
      const palmCenterPx = normalizedToCanvasXY(palmCenterNorm.x, palmCenterNorm.y);
      const p = smoothEraserPoint(palmCenterPx);

      // Dynamic eraser radius based on hand span (covers most of palm + fingers)
      const wrist = mapped[0];
      const middleTip = mapped[12];
      const indexTip = mapped[8];
      if (wrist && (middleTip || indexTip)) {
        const spanA = middleTip ? distancePx(wrist, middleTip) : 0;
        const spanB = indexTip ? distancePx(wrist, indexTip) : 0;
        const maxSpan = Math.max(spanA, spanB);

        const minR = 50 * dpr();
        const maxR = 220 * dpr();
        const eraserRadiusNow = clamp(maxSpan * 0.8, minR, maxR);
        eraseAt(p.x, p.y, eraserRadiusNow);
      }

      // Do not draw while erasing.
      return;
    }

    const indexTip = mapped[8];
    if (!indexTip) return;

    if (isDrawing) {
      const p = smoothPoint(indexTip);

      if (!wasDrawing) {
        // Start a new stroke
        drawCtx.beginPath();
        drawCtx.moveTo(p.x, p.y);
      } else {
        // Continue stroke
        drawCtx.lineTo(p.x, p.y);
        drawCtx.stroke();
      }
    }
  });

  // Camera setup
  async function startCamera() {
    // Note: MediaPipe's Camera utility internally uses requestAnimationFrame,
    // so frames are processed efficiently without manual intervals.
    const camera = new Camera(videoEl, {
      onFrame: async () => {
        if (!videoEl.videoWidth || !videoEl.videoHeight) return;
        await hands.send({ image: videoEl });
      },
      width: 1280,
      height: 720,
    });

    await camera.start();
  }

  // UI wiring
  lineWidthEl.addEventListener("input", () => {
    lineWidthValEl.textContent = String(lineWidthEl.value);
    configureDrawStyle();
  });

  window.addEventListener("resize", () => {
    resizeCanvases();
  });

  // Boot
  function init() {
    resizeCanvases();
    configureDrawStyle();

    lineWidthValEl.textContent = String(lineWidthEl.value);

    startCamera().catch((err) => {
      console.error(err);
      alert("Failed to start webcam / MediaPipe Hands. Check console and camera permissions.");
    });
  }

  init();
})();
