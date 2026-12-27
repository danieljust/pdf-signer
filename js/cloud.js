// The empty screen's point cloud: a sheet of paper with a signature found on it.

export function startCloud(canvas, button) {
  const ctx = canvas.getContext('2d');
  const css = getComputedStyle(document.documentElement);
  const token = (name) => css.getPropertyValue(name).trim();
  const colors = [token('--point-lo'), token('--point-mid'), token('--point-hi'), token('--color-accent')];
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  const points = [];
  const add = (x, y, tone) => {
    const z = 0.09 * Math.sin(x * 2.1) * Math.cos(y * 1.3); // the paper is not quite flat
    points.push({ x, y, z, tone });
  };
  const noise = (i) => ((Math.sin(i * 127.1) * 43758.5453) % 1) * 0.006;
  let i = 0;
  for (let y = -1.3; y <= 1.3; y += 0.034) for (let x = -0.95; x <= 0.95; x += 0.034) add(x + noise(i++), y + noise(i++), 0);
  [-0.95, -0.72, -0.56, -0.40, -0.24, 0.02, 0.18].forEach((y, row) => {
    const end = row === 0 ? 0.1 : 0.72 - (row % 3) * 0.18;
    for (let x = -0.72; x < end; x += 0.014) if (Math.sin(x * 31 + row * 5) > -0.75) add(x, y, row === 0 ? 2 : 1);
  });
  for (let x = -0.72; x < 0.72; x += 0.012) add(x, 0.93, 1);
  for (let t = 0; t <= 1; t += 0.0016) {
    add(-0.62 + 1.15 * t + 0.09 * Math.sin(t * 38), 0.74 - 0.17 * Math.sin(t * 27) * (1 - t * 0.55) - 0.09 * t, 3);
  }

  let held = still.matches, visible = true, clock = 0, last = 0, frame = 0, tiltX = 0, tiltY = 0;

  function draw() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const yaw = 0.55 * Math.sin((clock / 70) * Math.PI * 2 + 0.9) + tiltX;
    const pitch = -0.42 + tiltY;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const size = Math.min(w / 2.5, h / 3);
    const sweep = -1.5 + (((clock % 7) / 7) * 3);
    for (const p of points) {
      const x = p.x * cy + p.z * sy;
      const z1 = -p.x * sy + p.z * cy;
      const y = p.y * cp - z1 * sp;
      const z = p.y * sp + z1 * cp;
      const depth = 4 / (4 + z);
      const lit = Math.max(0, 1 - Math.abs(p.y - sweep) / 0.16);
      ctx.globalAlpha = Math.min(1, (p.tone === 0 ? 0.55 : 0.95) * depth * depth * 0.9 + lit * 0.5);
      ctx.fillStyle = colors[p.tone === 0 && lit > 0.4 ? 2 : p.tone];
      const r = (p.tone === 3 ? 2.4 : 1.4) * depth + lit * 0.5;
      ctx.fillRect(w / 2 + x * size * depth, h / 2 + y * size * depth, r, r);
    }
  }

  function tick(now) {
    frame = 0;
    clock += Math.min(0.05, (now - last) / 1000);
    last = now;
    draw();
    run();
  }
  function run() {
    if (!frame && !held && visible && !document.hidden) frame = requestAnimationFrame(tick);
  }
  function sync() {
    button.textContent = held ? 'Play' : 'Pause';
    if (held && frame) { cancelAnimationFrame(frame); frame = 0; }
    last = performance.now();
    run();
  }

  clock = 3.6; // the one still frame has the sweep mid-sheet
  button.addEventListener('click', () => { held = !held; sync(); });
  canvas.addEventListener('pointermove', (e) => {
    if (held) return;
    const r = canvas.getBoundingClientRect();
    tiltX = ((e.clientX - r.left) / r.width - 0.5) * 0.16;
    tiltY = ((e.clientY - r.top) / r.height - 0.5) * -0.12;
  });
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }).observe(canvas);
  new ResizeObserver(draw).observe(canvas);
  document.addEventListener('visibilitychange', sync);
  sync();
  draw();
}
