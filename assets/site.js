'use strict';
(() => {
  const $ = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const root = document.documentElement;
  const cover = $('.cover');
  const features = $('#features');
  const steps = all('.step');
  const screen = $('#screen');
  const image = $('#screen img');
  const gallery = $('.gallery');
  const motion = $('#motion');
  const compact = matchMedia('(max-width: 650px)');
  const clamp = n => Math.min(1, Math.max(0, n));
  const icon = (button, id) => button.querySelector('use').setAttribute('href', '#' + id);
  let quiet = root.classList.contains('quiet');
  let selected = 0;
  let size = Number(compact.matches);
  let manualSize = false;
  let lastImage = '';
  let anim;
  let frame = 0;
  let pointer;
  let ignoreClick = false;

  function menu(open) {
    $('#nav').classList.toggle('on', open);
    const button = $('.menu');
    button.setAttribute('aria-expanded', open);
    button.setAttribute('aria-label', open ? 'メニューを閉じる' : 'メニューを開く');
    icon(button, open ? 'close' : 'menu');
    if(open)$('#nav a')?.focus({preventScroll:true});
  }
  document.addEventListener('focusin',e=>{
    if($('#nav').classList.contains('on')&&!e.target.closest('#nav,.menu'))menu(false);
  });
  $('.menu').onclick = () => menu(!$('#nav').classList.contains('on'));
  document.addEventListener('click', e => {
    if (!e.composedPath().includes($('.menu')) && $('#nav').classList.contains('on')) menu(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#nav').classList.contains('on')) {
      menu(false);
      $('.menu').focus({preventScroll:true});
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

  // スライドの選択はページのスクロール位置から独立させる。
  const path = step => 'assets/screens/' + step.dataset.screen + (size ? '-mobile.png' : step.dataset.screen === 'ai' ? '.png?v=study111' : '.png?v=stack');
  function show(index) {
    if (index < 0 || index >= steps.length) return;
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
  steps.forEach((step, i) => step.onclick = () => show(i));
  $('#prev').onclick = () => show(selected - 1);
  $('#next').onclick = () => show(selected + 1);
  features.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || e.target.closest('#size')) return;
    e.preventDefault();
    show(selected + (e.key === 'ArrowRight' ? 1 : -1));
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
      show(selected + (x > 0 ? -1 : 1));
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

  // 演出を有効にしたときも、スクロール位置は読み取り専用。要素の高さは変えない。
  function position() {
    frame = 0;
    if (quiet) return;
    const rect = features.getBoundingClientRect();
    const area = $('#download').getBoundingClientRect();
    const height = window.innerHeight;
    if (height <= 0) return;
    cover.style.setProperty('--travel', clamp(window.scrollY / cover.offsetHeight).toFixed(4));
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
  compact.addEventListener('change', () => {
    if (!manualSize) {
      size = Number(compact.matches);
      show(selected);
    }
  });
  function setMotion(off) {
    quiet = off;
    root.classList.toggle('quiet', off);
    root.classList.toggle('motion-on', !off);
    motion.title = off ? '動きを再開する' : '動きを止める';
    motion.setAttribute('aria-label', motion.title);
    icon(motion, off ? 'play' : 'pause');
    if (off) {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('pageshow', schedule);
      cancelAnimationFrame(frame);
      frame = 0;
      anim?.cancel();
      gallery.style.transform = '';
      cover.removeAttribute('style');
      $('.halo').style.removeProperty('--drift');
    } else {
      window.addEventListener('scroll', schedule, {passive:true});
      window.addEventListener('resize', schedule, {passive:true});
      window.addEventListener('pageshow', schedule);
      schedule();
    }
  }
  motion.onclick = () => setMotion(!quiet);
  motion.hidden = false;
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
    if (!quiet) tilt(0,0);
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
  show(selected);
  setMotion(quiet);
})();

(() => {
  const sections = [];
  for (const id of ['news','faq']) {
    const section = document.getElementById(id);
    const rows = [...section.querySelectorAll('.lines > article,.lines > details')];
    const filter = document.createElement('div');
    filter.className = 'web-filters';
    filter.setAttribute('role','group');
    filter.setAttribute('aria-label','対象の絞り込み');
    const which = row => {
      if(id==='news'){
        const label=row.querySelector('time + span')?.textContent||'';
        return label.includes('デスクトップ')?'pc':label.includes('Web')?'web':'common';
      }
      if(['web-start','web-map'].includes(row.id))return 'web';
      const title=row.querySelector('summary').textContent;
      return /チェックを|スマホでも|課題のPDF|AI に送った/.test(title)?'common':'pc';
    };
    const apply = key => {
      filter.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.key===key)));
      rows.forEach(row=>{
        const type=which(row);
        row.hidden=key!=='all' && type!==key && !(key==='web'&&type==='common');
      });
    };
    for(const [key,label] of [['all','すべて'],['web','Web版と共通'],['common','共通のみ']]){
      const b=document.createElement('button');
      b.type='button';b.dataset.key=key;b.textContent=label;b.onclick=()=>apply(key);
      filter.append(b);
    }
    section.firstElementChild.append(filter);
    sections.push({rows,apply});
    apply('all');
  }
  function focusLink(){
    const row=document.getElementById(location.hash.slice(1));
    if(!row)return;
    const found=sections.find(s=>s.rows.includes(row));
    if(!found)return;
    const hidden=row.hidden;
    if(hidden)found.apply('all');
    if(row.tagName==='DETAILS'){
      row.open=true;
      row.querySelector('summary')?.focus({preventScroll:true});
    }
    if(hidden||row.id==='web-start')row.scrollIntoView({block:'start'});
  }
  window.addEventListener('hashchange',focusLink);
  document.addEventListener('click',e=>{
    const a=e.target.closest('a[href^="#"]');
    if(!a||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return;
    if(location.hash===a.hash)focusLink();
  });
  focusLink();
})();
