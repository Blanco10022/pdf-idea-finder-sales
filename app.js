// ---------- Footer year ----------
document.getElementById('year').textContent = new Date().getFullYear();

// ---------- Checkout ----------
const buyBtn = document.getElementById('buyBtn');
const buyNote = document.getElementById('buyNote');
async function startCheckout() {
  buyBtn.disabled = true;
  const original = buyBtn.textContent;
  buyBtn.textContent = 'Taking you to checkout…';
  buyNote.classList.remove('err');
  try {
    const res = await fetch('/api/checkout', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || !data.url) throw new Error(data.error || 'Could not start checkout');
    window.location.href = data.url;
  } catch (e) {
    buyNote.textContent = e.message + ' — if Stripe isn’t set up yet, add your keys in Vercel.';
    buyNote.classList.add('err');
    buyBtn.disabled = false;
    buyBtn.textContent = original;
  }
}
if (buyBtn) buyBtn.addEventListener('click', startCheckout);

// Returning from a canceled checkout → jump to pricing.
if (new URLSearchParams(location.search).get('canceled')) {
  document.getElementById('pricing')?.scrollIntoView();
}

// ---------- Mobile nav ----------
const navToggle = document.getElementById('navToggle');
const navLinks = document.getElementById('navLinks');
if (navToggle && navLinks) {
  navToggle.addEventListener('click', () => navLinks.classList.toggle('open'));
  navLinks.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => navLinks.classList.remove('open')));
}

// ---------- Hero showcase: tabbed + auto-rotating ----------
(function showcase() {
  const tabs = Array.from(document.querySelectorAll('.showcase-tab'));
  const shots = Array.from(document.querySelectorAll('.showcase-stage .shot'));
  if (!tabs.length || !shots.length) return;
  let i = 0;
  let timer;
  const show = (n) => {
    i = n;
    tabs.forEach((t, k) => t.classList.toggle('active', k === n));
    shots.forEach((s, k) => s.classList.toggle('active', k === n));
  };
  const start = () => {
    stop();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    timer = setInterval(() => show((i + 1) % shots.length), 4200);
  };
  const stop = () => timer && clearInterval(timer);
  tabs.forEach((t, k) => t.addEventListener('click', () => { show(k); start(); }));
  const stage = document.querySelector('.showcase');
  if (stage) { stage.addEventListener('mouseenter', stop); stage.addEventListener('mouseleave', start); }
  start();
})();

// ---------- Scroll reveal ----------
(function reveal() {
  const els = document.querySelectorAll('[data-reveal]');
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    els.forEach((el) => el.classList.add('in'));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  els.forEach((el) => io.observe(el));
})();
