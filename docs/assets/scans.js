// Stacked synthetic diffraction profiles for the documentation homepage.
(() => {
  const canvas = document.querySelector('.sl-hero canvas');
  const ctx = canvas?.getContext('2d');
  if (!ctx) return;

  const hero = canvas.parentElement;
  const toggle = hero.querySelector('button');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = matchMedia('(max-width: 40rem)');
  // The two edges of scilog-mark.svg, both sampled from the lower tip up.
  // Each scan starts as one strand between the edges of the white ribbon.
  const edges = [
    [
      [18.1, 85.2],
      [38, 80],
      [54.7, 73],
      [54.6, 62.5],
      [54.5, 51],
      [44.3, 46],
      [44.4, 33.8],
      [44.5, 16],
      [70, 13],
      [84.5, 15.6],
    ],
    [
      [18.1, 85.2],
      [42, 82.5],
      [61.4, 77],
      [61.5, 62.5],
      [61.6, 50],
      [51.3, 45],
      [51.2, 33.8],
      [51.1, 23],
      [66, 17.5],
      [84.5, 15.6],
    ],
  ];
  function sample(edge, x) {
    const i = Math.min(2, Math.floor(x * 3));
    const u = x * 3 - i,
      v = 1 - u;
    const [a, b, c, d] = edge.slice(i * 3, i * 3 + 4);
    return [0, 1].map(
      (k) => v ** 3 * a[k] + 3 * v * v * u * b[k] + 3 * v * u * u * c[k] + u ** 3 * d[k],
    );
  }

  function ease(value) {
    const x = Math.max(0, Math.min(value, 1));
    return x * x * (3 - 2 * x);
  }

  const mark = new Path2D();
  mark.moveTo(...edges[0][0]);
  for (const edge of [edges[0], [...edges[1]].reverse()]) {
    for (let i = 1; i < edge.length; i += 3) {
      mark.bezierCurveTo(...edge[i], ...edge[i + 1], ...edge[i + 2]);
    }
  }

  let width, height, steps, strands;
  let elapsed = 0;
  let phase = 0,
    tilt = 0,
    target = 0;
  let frame,
    last = 0,
    visible = false,
    paused = reduced.matches;

  function draw() {
    ctx.clearRect(0, 0, width, height);
    // Project the stack into a shallow perspective, back to front.
    const span = narrow.matches ? width : width * 0.65;
    const depth = Math.min(height * 0.95, span * 0.64);
    const center = narrow.matches ? width * 0.5 : width * 0.77;
    const baseline = narrow.matches ? height - depth * 0.15 : height * 0.88;
    const rows = narrow.matches ? 42 : 72;
    // Hold the mark briefly, unfold, then let the scans run before returning.
    const time = elapsed % 24;
    const still = paused && reduced.matches && elapsed === 0;
    const spread = still ? 0 : ease((Math.min(time, 24 - time) - 0.9) / 3.6);
    const size = Math.min(height, span * 0.58);
    const markCenter = narrow.matches ? width * 0.5 : width * 0.75;
    const palette = getComputedStyle(hero);
    const lines = ctx.createLinearGradient(0, baseline - depth * 0.8, 0, baseline);
    lines.addColorStop(0, '#ffffff');
    lines.addColorStop(0.36, palette.getPropertyValue('--sl-highlight'));
    lines.addColorStop(0.65, '#4d8292');
    lines.addColorStop(1, '#cbe3e8');
    ctx.strokeStyle = lines;
    const fade = ctx.createLinearGradient(center - span * 0.52, 0, center + span * 0.58, 0);
    fade.addColorStop(0, 'transparent');
    fade.addColorStop(0.19, '#fff');
    fade.addColorStop(0.88, '#fff');
    fade.addColorStop(1, 'transparent');

    function drawStack(progress, opacity) {
      const fan = Math.sin(progress * Math.PI);
      for (let i = 0; i <= rows; i++) {
        const z = i / rows;
        const t = phase - z * 4;
        const mix = progress + (z - 0.5) * fan * 0.28;
        const color = ease(progress * 2);
        const sideOffset = 0.035 * Math.cos(t);
        const shoulderOffset = 0.05 * Math.sin(t * 0.7);
        const peak = 0.48 + 0.076 * Math.sin(t) + 0.03 * tilt;
        const amplitude = 0.36 + 0.09 * Math.cos(t * 1.4);
        const shift = (z - 0.5) * (0.32 + tilt * 0.08);
        const left = center + span * (shift - 0.5);
        const base = baseline - depth * 0.36 * (1 - z);
        const trace = new Path2D();
        for (let j = 0; j <= steps; j++) {
          const x = j / steps;
          const d = (x - peak) * 14;
          const side = (x - 0.71 + sideOffset) * 21;
          const shoulder = (x - 0.27 + shoulderOffset) * 19;
          const signal =
            amplitude / (1 + d * d) +
            0.18 / (1 + side * side) +
            0.1 / (1 + shoulder * shoulder) +
            0.006 * Math.sin(46 * x + 2 * t);
          let px = left + span * x,
            py = base + depth * (0.12 * (x - 0.5) - signal);
          if (progress < 1) {
            const [ax, ay, dx, dy] = strands[j];
            const sx = markCenter + size * (ax + z * dx);
            const sy = height / 2 + size * (ay + z * dy);
            const bend = fan * (z - 0.5) * depth * 0.3 * Math.sin(Math.PI * x);
            px = sx + (px - sx) * mix + bend;
            py = sy + (py - sy) * mix + bend;
          }
          trace.lineTo(px, py);
        }

        if (progress > 0.7) {
          ctx.globalAlpha = opacity * ease((progress - 0.7) / 0.3);
          const fill = new Path2D(trace);
          fill.lineTo(left + span, base + depth * 0.1);
          fill.lineTo(left, base);
          ctx.fillStyle = 'rgba(0, 36, 53, .25)';
          ctx.fill(fill);
        }
        const highlight = Math.pow(0.5 + 0.5 * Math.cos(z * 9 - phase * 2), 14);
        ctx.globalAlpha = opacity * ((1 - color) * 0.78 + color * (0.52 + highlight * 0.48));
        ctx.lineWidth = 0.85 + 1.25 * highlight;
        ctx.stroke(trace);
        ctx.globalAlpha = 1;
      }
    }
    if (still) drawStack(1, 0.18);
    if (spread > 0) {
      drawStack(spread, ease(spread * 16));
      // Fade from the white mark into the scan palette without tinting the background.
      if (spread < 0.5) {
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = '#fff';
        ctx.globalAlpha = 1 - ease(spread * 2);
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    if (spread < 0.08) {
      ctx.save();
      ctx.translate(markCenter - size / 2, (height - size) / 2);
      ctx.scale(size / 100, size / 100);
      ctx.fillStyle = '#fff';
      ctx.globalAlpha = 1 - ease(spread / 0.08);
      ctx.fill(mark);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    steps = narrow.matches ? 144 : 240;
    strands = Array.from({ length: steps + 1 }, (_, j) => {
      const [x, y] = sample(edges[0], j / steps);
      const [x2, y2] = sample(edges[1], j / steps);
      return [(x - 50) / 100, (y - 50) / 100, (x2 - x) / 100, (y2 - y) / 100];
    });
    const scale = Math.min(devicePixelRatio, 2);
    canvas.width = width * scale;
    canvas.height = height * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    draw();
  }

  function animate(now) {
    if (now - last >= 32) {
      const before = elapsed % 24;
      elapsed += Math.min(now - last, 80) / 1000;
      phase = elapsed * 0.56;
      tilt += (target - tilt) * 0.08;
      // The solid mark is stationary on either side of the loop boundary.
      if (before >= 0.8 && before <= 23.2) draw();
      last = now;
    }
    frame = requestAnimationFrame(animate);
  }

  function sync() {
    cancelAnimationFrame(frame);
    toggle.setAttribute('aria-label', paused ? 'Play animation' : 'Pause animation');
    if (visible && !paused && !document.hidden) frame = requestAnimationFrame(animate);
  }

  toggle.hidden = false;
  toggle.onclick = () => {
    if (paused && elapsed === 0) elapsed = 0.9;
    paused = !paused;
    sync();
  };
  reduced.onchange = () => {
    paused = reduced.matches;
    if (paused) {
      elapsed = phase = 0;
    }
    draw();
    sync();
  };
  hero.onpointermove = (event) => {
    target = (2 * (event.clientX - hero.getBoundingClientRect().left)) / width - 1;
  };
  hero.onpointerleave = () => {
    target = 0;
  };
  document.addEventListener('visibilitychange', sync);
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(hero);
})();
