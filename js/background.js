// Animated Vanta.js backgrounds with a switch: Fog, Topology or Off.
// Each effect's libraries load from a CDN only when it is first chosen. The choice is remembered.

const BACKGROUNDS = {
  fog: {
    label: 'Fog',
    scripts: [
      'https://cdnjs.cloudflare.com/ajax/libs/three.js/r134/three.min.js',
      'https://cdn.jsdelivr.net/npm/vanta@0.5.24/dist/vanta.fog.min.js',
    ],
    // Settings from vantajs.com/?effect=fog
    create: el => window.VANTA.FOG({
      el,
      mouseControls: true,
      touchControls: true,
      gyroControls: false,
      minHeight: 200.0,
      minWidth: 200.0,
      highlightColor: 0x000000,
      midtoneColor: 0x343434,
      lowlightColor: 0x373737,
      baseColor: 0x0c0c0c,
      blurFactor: 0.9,
      speed: 3.0,
      zoom: 2.5,
      scale: 2.0,
      scaleMobile: 4.0,
    }),
  },
  topology: {
    label: 'Topology',
    scripts: [
      'https://cdnjs.cloudflare.com/ajax/libs/p5.js/1.1.9/p5.min.js',
      'https://cdn.jsdelivr.net/npm/vanta@0.5.24/dist/vanta.topology.min.js',
    ],
    // Settings from vantajs.com/?effect=topology
    create: el => window.VANTA.TOPOLOGY({
      el,
      mouseControls: true,
      touchControls: true,
      gyroControls: false,
      minHeight: 200.0,
      minWidth: 200.0,
      scale: 1.0,
      scaleMobile: 1.0,
      color: 0xffffff,
      backgroundColor: 0x000000,
    }),
  },
  off: { label: 'Off' },
};

const scriptCache = {};
function loadScript(src) {
  if (!scriptCache[src]) {
    scriptCache[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = false;
      s.onload = resolve;
      s.onerror = () => { delete scriptCache[src]; reject(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
  }
  return scriptCache[src];
}

let bgEffect = null, bgRequest = 0;
async function setBackground(name) {
  if (!BACKGROUNDS[name]) name = 'off';
  const request = ++bgRequest;
  localStorage.setItem('background', name);
  document.querySelectorAll('.bg-option').forEach(b => {
    const on = b.dataset.bg === name;
    b.classList.toggle('active', on); b.setAttribute('aria-pressed', on);
  });

  if (bgEffect) { bgEffect.destroy(); bgEffect = null; }
  const el = document.getElementById('bg');
  el.innerHTML = '';
  const bg = BACKGROUNDS[name];
  if (!bg.create) return;

  try {
    for (const src of bg.scripts) await loadScript(src); // in order: the library, then the effect
  } catch (err) {
    console.warn('Background unavailable:', err.message); // offline or blocked: plain black
    return;
  }
  if (request !== bgRequest) return; // switched again while loading
  bgEffect = bg.create(el);
}

(function initBackground() {
  const saved = localStorage.getItem('background');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Fog by default; people who ask for less motion start with it off but can still switch it on.
  setBackground(saved || (reduceMotion ? 'off' : 'fog'));

  document.getElementById('bgSwitch')?.addEventListener('click', e => {
    const b = e.target.closest('.bg-option');
    if (b) setBackground(b.dataset.bg);
  });
})();
