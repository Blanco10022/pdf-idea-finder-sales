document.getElementById('year').textContent = new Date().getFullYear();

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
    buyNote.textContent = e.message + ' — if Stripe isn\u2019t set up yet, add your keys in Vercel.';
    buyNote.classList.add('err');
    buyBtn.disabled = false;
    buyBtn.textContent = original;
  }
}
buyBtn.addEventListener('click', startCheckout);

// If the user came back from a canceled checkout, keep them on pricing.
if (new URLSearchParams(location.search).get('canceled')) {
  document.getElementById('pricing')?.scrollIntoView();
}
