'use strict';
(() => {
  const $ = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const root = document.documentElement;
  const cover = $('.cover');
  const features = $('#features');
  const stage = $('.showcase');
  const steps = all('.step');
  const screen = $('#screen');
  const image = $('#screen img');
  const gallery = $('.gallery');
  const motion = $('#motion');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 650px)');
  const clamp = n => Math.min(1, Math.max(0, n));
  const icon = (button, id) => button.querySelector('use').setAttribute('href', '#' + id);
  let quiet = reduce.matches;
  let selected = 0;
  let size = Number(compact.matches);
  let manualSize = false;
  let lastImage = '';
  let anim;
  let frame = 0;
  let pinned = false;
  let pointer;
  let ignoreClick = false;


  function menu(open) {
    $('#nav').classList.toggle('on', open);
    const button = $('.menu');
    button.setAttribute('aria-expanded', open);
    button.setAttribute('aria-label', open ? 'メニューを閉じる' : 'メニューを開く');
    icon(button, open ? 'close' : 'menu');
  }
  $('.menu').onclick = () => menu(!$('#nav').classList.contains('on'));
  document.addEventListener('click', e => {
    if (!e.composedPath().includes($('.menu')) && $('#nav').classList.contains('on')) menu(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#nav').classList.contains('on')) {
      menu(false);
      $('.menu').focus();
    }
  });
  all('.dismiss').forEach(btn => btn.onclick = () => btn.closest('dialog').close());
  all('dialog').forEach(dialog => dialog.onclick = e => { if (e.target === dialog) dialog.close(); });
  all('.termsLink').forEach(btn => btn.onclick = () => {
    const dialog = $('#legal');
    dialog.showModal();
    dialog.scrollTop = 0;
  });
  function zoom(img) {
    $('#zoom img').src = img.src;
    $('#zoom img').alt = img.alt;
    $('#zoom').showModal();
  }
  all('[data-zoom]').forEach(btn => btn.onclick = () => zoom(btn.querySelector('img')));
  screen.onclick = e => { if (!ignoreClick || e.detail === 0) zoom(image); };

  // 縦スクロールと手動の選択を、同じ4枚のスライドに対応させる。
  const path = step => 'assets/screens/' + step.dataset.screen + (size ? '-mobile.png' : '.png?v=stack');
  function show(index) {
    const src = path(steps[index]);
    if (src === lastImage) return;
    const sign = index === selected ? 0 : index > selected ? 1 : -1;
    selected = index;
    steps.forEach((step, i) => step.setAttribute('aria-pressed', i === index));
    all('#size button').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.size) === size));
    screen.dataset.size = size;
    const name = steps[index].querySelector('b').textContent + (size ? '（スマホ）' : '（PC）');
    image.alt = name + 'の画面例';
    screen.setAttribute('aria-label', name + 'の画面例を拡大');
    image.src = src;
    $('#number').textContent = '0' + (index + 1);
    $('.track i').style.transform = 'scaleX(' + ((index + 1) / steps.length) + ')';
    $('#prev').disabled = index === 0;
    $('#next').disabled = index === steps.length - 1;
    anim?.cancel();
    if (lastImage && !quiet && image.animate) {
      anim = image.animate([
        { opacity: .1, transform: 'translateX(' + (sign * 10) + '%) scale(.94)' },
        { opacity: 1, transform: 'none' }
      ], { duration: 440, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    lastImage = src;
  }
  function select(index) {
    if (index < 0 || index >= steps.length) return;
    if (pinned) {
      const rect = features.getBoundingClientRect();
      const travel = rect.height - stage.offsetHeight;
      const offset = (index + .5) / steps.length;
      window.scrollTo({ top: window.scrollY + rect.top + offset * travel, behavior: 'instant' });
    }
    show(index);
  }
  steps.forEach((step, i) => step.onclick = () => select(i));
  $('#prev').onclick = () => select(selected - 1);
  $('#next').onclick = () => select(selected + 1);
  features.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || e.target.closest('#size')) return;
    e.preventDefault();
    select(selected + (e.key === 'ArrowRight' ? 1 : -1));
    if (e.target.closest('.step')) steps[selected].focus({preventScroll:true});
  });
  all('#size button').forEach(btn => btn.onclick = () => {
    manualSize = true;
    size = Number(btn.dataset.size);
    show(selected);
  });
  screen.addEventListener('pointerdown', e => {
    ignoreClick = false;
    if (!e.isPrimary || e.button !== 0) return;
    screen.setPointerCapture(e.pointerId);
    pointer = { x: e.clientX, y: e.clientY };
  });
  screen.addEventListener('pointercancel', () => {pointer = null;});
  screen.addEventListener('pointerup', e => {
    if (!pointer || !e.isPrimary) return;
    const x = e.clientX - pointer.x;
    const y = e.clientY - pointer.y;
    pointer = null;
    if (Math.abs(x) > 32 && Math.abs(x) > Math.abs(y)) {
      ignoreClick = true;
      select(selected + (x > 0 ? -1 : 1));
    }
  });
  // 必要な幅の画像だけを機能紹介の手前で読み込む。
  const near = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) {
      near.disconnect();
      steps.forEach(step => {
        const img = new Image();
        img.src = path(step);

      });
    }
  }, {rootMargin:'380px'});
  near.observe(features);

  function position() {
    frame = 0;
    if (quiet) return;
    const rect = features.getBoundingClientRect();
    const area = $('#download').getBoundingClientRect();
    const height = window.innerHeight;
    if (rect.top > -15) {
      cover.style.setProperty('--travel', clamp(window.scrollY / cover.offsetHeight).toFixed(4));
    }
    if (pinned) {
      const distance = rect.height - stage.offsetHeight;
      const progress = clamp(-rect.top / distance);
      show(Math.min(steps.length - 1, Math.floor(progress * steps.length)));
    }
    if (rect.top < height && rect.bottom > 0) {
      const entry = clamp(rect.top / height);
      const exit = clamp((height - rect.bottom) / height);
      gallery.style.transform = 'perspective(1400px) rotateX(' + (entry * 13 - exit * 8) +
        'deg) translateY(' + ((entry - exit) * 9) + '%) scale(' + (1 - (entry + exit) * .095) + ')';
    }
    if (area.top < height && area.bottom > 0) {
      $('.halo').style.setProperty('--drift', (area.top / height * -9).toFixed(2) + '%');
    }
  }
  function schedule() {
    if (!frame && !quiet) frame = requestAnimationFrame(position);
  }
  function layout() {
    if (!manualSize) size = Number(compact.matches);
    show(selected);
    // 高さが足りない端末では固定をやめ、通常のスクロールで全操作を見せる。
    const old = pinned;
    pinned = !quiet && window.innerHeight >= 665 &&
      stage.offsetHeight <= window.innerHeight + 1 && stage.offsetHeight >= 420;
    if (pinned !== old) {
      const rect = features.getBoundingClientRect();
      const relative = -rect.top;
      features.classList.toggle('pinned', pinned);
      const shift = features.offsetHeight - rect.height;
      if (rect.bottom <= 0) window.scrollTo({ top: scrollY + shift, behavior:'instant' });
      else if (relative > 0) {
        const offset = pinned ? (features.offsetHeight - stage.offsetHeight) * (selected + .5) / steps.length : 0;
        window.scrollTo({top:scrollY + rect.top + offset,behavior:'instant'});
      }
    }
    schedule();
  }
  function setMotion(off) {
    quiet = off;
    root.classList.toggle('quiet', off);
    root.classList.toggle('motion-on', !off);
    motion.title = off ? '動きを再開する' : '動きを止める';
    motion.setAttribute('aria-label', motion.title);
    icon(motion, off ? 'play' : 'pause');
    if (off) {
      anim?.cancel();
      gallery.style.transform = '';
      cover.removeAttribute('style');
      $('.halo').style.removeProperty('--drift');
    }
    layout();
  }
  motion.onclick = () => setMotion(!quiet);
  motion.hidden = false;
  reduce.addEventListener('change', e => setMotion(e.matches));
  window.addEventListener('resize', layout, {passive:true});
  window.addEventListener('scroll', schedule, {passive:true});
  window.addEventListener('pageshow', schedule);
  let pointerFrame = 0;
  function tilt(x, y) {
    cover.style.setProperty('--turn', x * 6 + 'deg');
    cover.style.setProperty('--tilt', -y * 5 + 'deg');
    cover.style.setProperty('--px', -x * 32 + 'px');
    cover.style.setProperty('--py', -y * 24 + 'px');
  }
  cover.addEventListener('pointermove', e => {
    if (quiet || e.pointerType !== 'mouse' || pointerFrame) return;
    pointerFrame = requestAnimationFrame(() => {
      pointerFrame = 0;
      if (!quiet) tilt(e.clientX / innerWidth - .5, e.clientY / innerHeight - .5);
    });
  });
  cover.addEventListener('pointerleave', () => {
    cancelAnimationFrame(pointerFrame);
    pointerFrame = 0;
    tilt(0,0);
  });
  const reveal = new IntersectionObserver(entries => {
    for (const item of entries) if (item.isIntersecting) {
      item.target.classList.add('seen');
      reveal.unobserve(item.target);
    }
  }, {rootMargin:'0px 0px -4% 0px'});
  all('.platform').forEach((el,i) => el.style.setProperty('--delay', i * 60 + 'ms'));
  all('.reveal, #news h2, #faq h2, #faq details').forEach(el => {
    el.classList.add('reveal');
    reveal.observe(el);
  });
  root.classList.add('js');
  setMotion(quiet);
  document.fonts.ready.then(layout);
})();
