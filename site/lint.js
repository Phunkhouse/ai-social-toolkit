// Lint playground: applies the toolkit's language rules (warning W1) the way
// scripts/check-package.mjs does. scripts/build-site.sh copies the rule files
// from references/language/ into rules/, so the page never holds its own copy.
(async () => {
  const RULES = {};
  try {
    for (const lang of ['en', 'cs']) {
      const res = await fetch(`rules/${lang}.lint.json`);
      if (!res.ok) throw new Error(res.status);
      RULES[lang] = (await res.json()).rules;
    }
  } catch {
    document.getElementById('play-foot').textContent =
      'The rule files could not be loaded. Build the site with ./scripts/build-site.sh and serve the output folder.';
    return;
  }
  const SAMPLES = {
    en: { gen: "Big news! We're thrilled to announce our new season — a must-see lineup that will elevate your evenings. Whether you're a film buff or just curious, it's not just cinema, it's an experience — tag a friend!",
          human: "Friday, 19:30: The Long Winter, a documentary about the last working mill in the valley. The director stays for a Q&A afterwards. Tickets €8 at the door." },
    cs: { gen: "Zdravíme, tu je Kino na Rohu! Nenechte si ujít naprosto unikátní projekci v 7 PM. Bude to \"zážitek\", tak neváhejte a dejte nám vědět v komentářích!",
          human: "Pátek 19:30: Dlouhá zima, dokument o posledním mlýnu na Vysočině. Po projekci beseda s režisérkou. Vstupné 120 Kč na místě." }
  };
  const state = { lang: 'en', en: { variant: 'en-GB' }, cs: { address: 'vy' }, focus: null };
  const $ = (id) => document.getElementById(id);
  const input = $('input');
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function lint(text) {
    const cfg = state[state.lang];
    const out = [];
    for (const r of RULES[state.lang]) {
      if (r.enabled === false) continue;
      if (r.when && Object.entries(r.when).some(([k, v]) => cfg[k] !== v)) continue;
      let re; try { re = new RegExp(r.pattern, (r.flags || '').replace('g', '') + 'g'); } catch { continue; }
      const ms = [...text.matchAll(re)].filter((m) => m[0].length);
      if (ms.length > (r.max ?? 0)) out.push({ rule: r, ranges: ms.map((m) => [m.index, m.index + m[0].length]), hits: [...new Set(ms.map((m) => m[0].trim()))] });
    }
    return out;
  }

  function render() {
    const text = input.value;
    const found = lint(text);
    // marks
    const owner = new Array(text.length).fill(-1);
    found.forEach((f, i) => f.ranges.forEach(([a, b]) => { for (let k = a; k < b; k++) if (owner[k] === -1 || i === state.focus) owner[k] = i; }));
    let html = '', k = 0;
    while (k < text.length) {
      const o = owner[k]; let j = k;
      while (j < text.length && owner[j] === o) j++;
      const seg = esc(text.slice(k, j));
      html += o === -1 ? seg : `<mark class="${o === state.focus ? 'focus' : ''}" title="${esc(found[o].rule.message)}">${seg}</mark>`;
      k = j;
    }
    $('marked').innerHTML = html || '<span style="color:var(--muted)">Nothing to check yet.</span>';
    $('count').textContent = found.length ? `${found.length} warning${found.length > 1 ? 's' : ''}` : 'Findings';
    const list = $('findings');
    if (!found.length && text.trim()) {
      list.innerHTML = `<li class="clean">✓ ${state.lang === 'cs' ? 'Žádné varování. Zní to jako od člověka.' : 'No warnings. Reads like a person wrote it.'}</li>`;
    } else {
      list.innerHTML = found.map((f, i) => `<li><button data-i="${i}" aria-pressed="${i === state.focus}"><span class="id">${esc(f.rule.id.split('.')[1])}</span><span class="msg">${esc(f.rule.message)}</span><span class="hit">${f.hits.slice(0, 3).map((h) => '“' + esc(h) + '”').join(', ')}</span></button></li>`).join('');
    }
    $('file').textContent = state.lang;
    $('file-link').href = `https://github.com/Phunkhouse/ai-social-toolkit/blob/main/references/language/${state.lang}.lint.json`;
  }

  $('findings').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    const i = +b.dataset.i; state.focus = state.focus === i ? null : i; render();
  });
  input.addEventListener('input', () => { state.focus = null; render(); });

  function setLang(l) {
    state.lang = l; state.focus = null;
    $('lang-en').setAttribute('aria-pressed', l === 'en'); $('lang-cs').setAttribute('aria-pressed', l === 'cs');
    $('opt-en').hidden = l !== 'en'; $('opt-cs').hidden = l !== 'cs';
    $('s-gen').textContent = l === 'cs' ? 'Načíst příspěvek, který zní generovaně' : 'Load a generated-sounding post';
    $('s-human').textContent = l === 'cs' ? 'Načíst příspěvek od člověka' : 'Load one a person wrote';
    input.value = SAMPLES[l].gen; render();
  }
  $('lang-en').onclick = () => setLang('en');
  $('lang-cs').onclick = () => setLang('cs');
  for (const [groupId, key, lang] of [['variant', 'variant', 'en'], ['address', 'address', 'cs']]) {
    $(groupId).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      state[lang][key] = b.dataset.v;
      [...$(groupId).children].forEach((c) => c.setAttribute('aria-pressed', c === b));
      state.focus = null; render();
    });
  }
  $('s-gen').onclick = () => { input.value = SAMPLES[state.lang].gen; state.focus = null; render(); };
  $('s-human').onclick = () => { input.value = SAMPLES[state.lang].human; state.focus = null; render(); };

  document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const code = b.previousElementSibling;
    try { await navigator.clipboard.writeText(code.textContent); b.textContent = 'Copied'; }
    catch { const r = document.createRange(); r.selectNodeContents(code); const s = getSelection(); s.removeAllRanges(); s.addRange(r); b.textContent = 'Selected'; }
    setTimeout(() => (b.textContent = 'Copy'), 1500);
  }));

  setLang('en');
})();
