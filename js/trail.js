// Mouse trail: a thin white line that follows the cursor and fades out. Off by default, toggled in Settings.
(function () {
  const LIFE = 380;            // ms a point stays visible
  const canvas = document.createElement('canvas');
  canvas.className = 'mouse-trail';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  let pts = [], on = false, frame = 0, dpr = 1;

  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  }
  function move(e) {
    if (e.pointerType !== 'mouse') return;
    const now = performance.now();
    // coalesced events give the in-between positions, so fast moves stay smooth
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    (evs.length ? evs : [e]).forEach(ev => pts.push({ x: ev.clientX, y: ev.clientY, t: now }));
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function draw() {
    frame = 0;
    const now = performance.now();
    pts = pts.filter(p => now - p.t < LIFE);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (pts.length > 2) {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      let from = pts[0];
      for (let i = 1; i < pts.length - 1; i++) {
        const to = mid(pts[i], pts[i + 1]);
        const life = 1 - (now - pts[i].t) / LIFE;            // 1 = newest, 0 = about to vanish
        ctx.strokeStyle = `rgba(255, 255, 255, ${(life * life * 0.85).toFixed(3)})`;
        ctx.lineWidth = 0.5 + life * 2;
        ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.quadraticCurveTo(pts[i].x, pts[i].y, to.x, to.y); ctx.stroke();
        from = to;
      }
    }
    if (pts.length) frame = requestAnimationFrame(draw);
  }
  function setTrail(enable) {
    on = enable;
    localStorage.setItem('mouseTrail', on ? 'on' : 'off');
    const t = document.getElementById('trailToggle');
    if (t) t.checked = on;
    if (on) {
      size(); document.body.appendChild(canvas);
      addEventListener('pointermove', move, { passive: true });
      addEventListener('resize', size);
    } else {
      removeEventListener('pointermove', move);
      removeEventListener('resize', size);
      cancelAnimationFrame(frame); frame = 0; pts = []; canvas.remove();
    }
  }
  window.setTrail = setTrail;
  setTrail(localStorage.getItem('mouseTrail') === 'on');
  document.getElementById('trailToggle')?.addEventListener('change', e => setTrail(e.target.checked));
})();
