// The point on each roof/field uses the Blender camera guide, converted to glTF Y-up metres.
// name, symbol, x, y, z, view width, orbit angle, tilt from vertical, search aliases
const groups = [
  ['校舎', [
    ['本館','school',12.29,8.4,-14.25,108,-29,56,'ほんかん 管理棟'],
    ['図書館','book',53.57,9,-29.98,92,-26,58,'としょかん 図書室'],
    ['1号館','hall',85.02,9.3,-32.44,88,-20,54,'一号館 いちごうかん'],
    ['2号館','hall',133.68,13.3,22.61,127,-22,59,'二号館 にごうかん'],
    ['3号館','hall',134.66,13.4,-6.39,121,-38,39,'三号館 さんごうかん'],
    ['4号館','hall',154.32,8.4,-31.95,116,157,49,'四号館 よんごうかん'],
    ['1号館の曲線階段','stairs',101.9,2.5,-10.3,34,1.5,42,'外階段 階段'],
    ['2・3号館の渡り廊下','stairs',128.76,5,6.39,69,-53,61,'連絡通路 わたりろうか']
  ]],
  ['共用施設', [
    ['高専会館','food',58.48,5.9,60.45,86,-49,58,'食堂 学食 売店 こうせんかいかん'],
    ['学生会館','hall',199.04,10.2,-21.62,91,-43,41,'がくせいかいかん'],
    ['正門','gate',26.54,4.4,162.67,110,-24,51,'入口 せいもん'],
    ['駐車場','parking',-45.7,-3.2,-30.47,83,-32,39,'ちゅうしゃじょう パーキング'],
    ['正門側の駐車場','parking',20.15,.72,77.16,100,-35,43,'ちゅうしゃじょう パーキング']
  ]],
  ['運動施設', [
    ['体育館','ball',209.85,13,10.32,114,-34,52,'たいいくかん'],
    ['武道館','hall',238.85,7.6,12.29,82,38,55,'ぶどうかん'],
    ['第1グラウンド','sport',160.71,2.42,72.74,206,-32,49,'運動場 第一 陸上 トラック グランド ぐらうんど'],
    ['第2グラウンド','sport',-186.26,-8.5,-51.11,186,16,47,'運動場 第二 野球 グランド ぐらうんど'],
    ['テニスコート','ball',-74.7,-3.35,-12.29,103,-26,48,'てにす'],
    ['雨天練習場','hall',-58.98,3.6,-73.23,120,-23,58,'うてん 屋内']
  ]]
];
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const desktop = location.protocol === 'kadai:' && params.get('desktop') === '1';
const embedded = window.parent !== window && params.has('embed');
const narrow = matchMedia('(max-width:850px),(max-height:500px)');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const colors = [['#a9d3ff','#223247','#235e9c'],['#ffcb99','#392f28','#cb632a'],['#90dfc2','#1e3532','#117d69']];
const icon = id => '<svg aria-hidden="true"><use href="#'+id+'"/></svg>';
const spots = groups.flatMap(([category,rows],group)=>rows.map(([name,glyph,x,y,z,width,az,polar,aliases])=>({name,glyph,x,y,z,width,az,polar,aliases,category,group})));
let selected = null, area = 'all', topDown = false, labels = true, view;
const matches = text => text.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,x=>String.fromCharCode(x.charCodeAt(0)-96)).replace(/[\s・、.-]+/g,'');
// Coordinates in the supplied 960 x 540 poster layout, in the same order as the directory.
const posterXY=[[470,217],[521,182],[566,166],[669,202],[654,170],[668,140],[591,206],[665,184],[579,281],[739,131],[590,406],[376,235],[534,319],[773,157],[816,154],[736,256],[158,277],[343,267],[332,188]];
function locateOnPoster(){
  const panel=$('fallback'),pin=$('map-pin'),img=panel.querySelector('img');
  pin.hidden=!selected;
  if(!selected||panel.hidden||!img.naturalWidth)return;
  const xy=posterXY[spots.indexOf(selected)];
  const x=img.clientWidth*xy[0]/960,y=img.clientHeight*xy[1]/540;
  pin.style.left=x+'px';pin.style.top=y+'px';
  panel.scrollTo(x-panel.clientWidth/2,y-panel.clientHeight/2);
}
function placeURL(){
  const u=new URL('./',location.href);
  if(selected)u.searchParams.set('spot',selected.name);
  return u.href;
}
$('share').onclick=async()=>{
  if(!selected)return;
  const value=placeURL();
  try{await navigator.clipboard.writeText(value);$('share').textContent='コピー済';setTimeout(()=>$("share").textContent='共有',2000);}
  catch{ $('copy-url').value=value;$('copy-panel').showModal();$('copy-url').select(); }
};
$('fallback').querySelector('img').onload=locateOnPoster;
window.addEventListener('resize',()=>{if(!$('fallback').hidden)locateOnPoster()});
const gate = spots.find(p=>p.name==='正門');

function exit() {
  if (desktop) window.close();
  else if (embedded) parent.postMessage('nabari:close','*');
  else location.href = '../';
}
if (desktop) $('refs').hidden = true;
$('exit').onclick = exit;
$('exit').setAttribute('aria-label', desktop || embedded ? 'マップを閉じる' : '課題ダッシュボード公式サイトへ');
$('about').onclick = ()=>$('help').showModal();
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('button').onclick = ()=>dialog.close();
  dialog.addEventListener('click',e=>{if(e.target!==dialog)return;
    const bounds=dialog.getBoundingClientRect();
    if(e.clientX<bounds.left||e.clientX>bounds.right||e.clientY<bounds.top||e.clientY>bounds.bottom)dialog.close();});
}
function poster() {
  $('help').close();
  $('poster').showModal();
  const img = $('paper').querySelector('img');
  img.style.width = ''; $('paper').scrollTo(0,0);
  img.onclick = e=>{
    const wide = img.offsetWidth > Math.max(1080,$('paper').clientWidth)+2;
    const x=e.offsetX/img.offsetWidth, y=e.offsetY/img.offsetHeight;
    img.style.width = wide?'':'max(2150px, 170%)';
    $('paper').scrollTo(x*img.offsetWidth-$('paper').clientWidth/2,y*img.offsetHeight-$('paper').clientHeight/2);
  };
}
$('busy-guide').onclick = $('static-map').onclick = $('guide').onclick = poster;
function drawer(open, restore=false) {
  open = !!(open && narrow.matches);
  document.body.classList.toggle('expanded',open);
  $('shade').hidden = !open; $('find').setAttribute('aria-expanded',String(open));
  $('map-view').inert = open; $('find').inert = open; document.querySelector('header').inert = open;
  if (open) $('hide-list').focus();
  else if(restore && narrow.matches) $('find').focus();
}
$('find').onclick = ()=>drawer(true);
$('hide-list').onclick = $('shade').onclick = ()=>drawer(false,true);
narrow.addEventListener('change',()=>drawer(false));
function list() {
  const query = matches($('keyword').value);
  $('results').replaceChildren();
  let previous='',count=0;
  for(const spot of spots){
    if(!matches(spot.name+spot.category+spot.aliases).includes(query))continue;
    if(previous!==spot.category){
      const h=document.createElement('h3');h.textContent=previous=spot.category;
      $('results').append(h);
    }
    const btn=document.createElement('button');
    btn.className='row';
    btn.innerHTML='<span>'+icon(spot.glyph)+'</span>'+spot.name+icon('chevron');
    btn.style.setProperty('--c',colors[spot.group][0]);
    btn.style.setProperty('--bg',colors[spot.group][1]);
    btn.setAttribute('aria-pressed',String(selected===spot));
    btn.onclick=()=>select(spot);
    $('results').append(btn);spot.button=btn;count++;
  }
  $('count').textContent=count+'件';
  if(!count)$('results').innerHTML='<p>該当する施設がありません。<br>「図書館」や「1号館」で探せます。</p>';
  $('results').scrollTop=0;
}
list();
$('keyword').oninput = list;
$('keyword').onkeydown = e=>{
  if(e.key==='Enter'&&!e.isComposing)$('results').querySelector('button')?.click();
};
function activeArea(next) {
  area=next;
  document.querySelectorAll('[data-area]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.area===area)));
}
// 学校の施設紹介ページに掲載された写真へのリンク。未確認の出入口は示さない。
const officialPhotos=new Map([
  ['本館','aed_honkan'],['体育館','aed_taiikukan'],['高専会館','kousenkaikan'],
  ['第1グラウンド','ground1'],['第2グラウンド','ground2'],['雨天練習場','utenrenshujou'],
  ['テニスコート','tennis2'],['武道館','budoukan2']
]);
function select(spot) {
  const photo=$('facility-photo'),key=officialPhotos.get(spot?.name);
  photo.hidden=!key||desktop;
  if(key){
    const entry=key.startsWith('aed_');
    photo.textContent=entry?'玄関写真 ↗':'施設写真 ↗';
    photo.setAttribute('aria-label',spot.name+'の'+(entry?'玄関':'施設')+'写真を学校公式サイトで開く');
    photo.href='https://www.ktc.ac.jp/img/about/map/'+key+'.jpg';
  }
  selected=spot;
  $('another').href=placeURL();
  locateOnPoster();
  for(const p of spots) p.button?.setAttribute('aria-pressed',String(p===selected));
  $('selection').hidden=!spot;
  $('selection').querySelector('strong').textContent=spot?.name||'';
  $('live').textContent=spot?spot.name+'を表示':'';
  if(spot){
    activeArea(spot===gate?'gate':'');
    drawer(false);
    if(narrow.matches)($('fallback').hidden?$('scene'):$('fallback')).focus({preventScroll:true});
    else if(spot.button?.isConnected)spot.button.scrollIntoView({block:'nearest'});
    view?.focus();
  }
}
function setMode(up){
  topDown=up;
  $('orbit').setAttribute('aria-pressed',String(!up));
  $('flat').setAttribute('aria-pressed',String(up));
  $('keys').innerHTML=(up?'ドラッグで移動':'ドラッグで回転・右ドラッグで移動')+'<br>スクロールで拡大・縮小';
}
function choose(name) {
  if (name==='gate')return select(gate);
  select(null);activeArea(name);view?.focus();
}
$('selection').querySelector('button').onclick=()=>choose('all');
document.querySelectorAll('[data-area]').forEach(b=>b.onclick=()=>choose(b.dataset.area));
$('orbit').onclick=()=>{setMode(false);view?.mode()};
$('flat').onclick=()=>{setMode(true);view?.mode()};
$('labels').onclick=()=>{
  labels=!labels;$('labels').setAttribute('aria-pressed',String(labels));
  $('markers').hidden=!labels;view?.draw();
};
$('north').onclick=()=>view?.north();
$('fit').onclick=()=>{setMode(false);choose('all')};
$('in').onclick=()=>view?.zoom(1.42);
$('out').onclick=()=>view?.zoom(1/1.42);
$('again').onclick=()=>{
  const next=new URL(location.href);
  if(selected)next.searchParams.set('spot',selected.name);
  else next.searchParams.delete('spot');
  if(next.href===location.href)location.reload();
  else location.replace(next.href);
};
window.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]')||e.isComposing)return;
  if(e.key==='Escape'){
    if(document.body.classList.contains('expanded'))drawer(false,true);
    else if(selected)choose('all');
    else if(embedded||desktop)exit();
    return;
  }
  if(e.ctrlKey||e.altKey||e.metaKey||document.body.classList.contains('expanded')||e.target.tagName==='INPUT')return;
  if(e.key==='+'||e.key==='=')$('in').click();
  else if(e.key==='-')$('out').click();
  else if(e.key==='Home')$('fit').click();
});
function fallback(){
  if(document.body.classList.contains('failed'))return;
  drawer(false);
  document.body.classList.add('failed');
  $('busy').hidden=true;
  $('error').hidden=$('fallback').hidden=false;
  $('fallback').querySelector('img').src='./map.webp';
  for(const id of ['scene','zoom','markers','meter','north'])$(id).hidden=true;
  locateOnPoster();
}
const initial=spots.find(p=>p.name===params.get('spot'));
if(initial)select(initial);
if(embedded)parent.postMessage('nabari:ready','*');
const timeout=setTimeout(fallback,60000);
async function start(){
  const T=await import('./engine.js');
  const canvas=$('scene'), host=$('map-view');
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'low-power'});
  canvas.addEventListener('webglcontextlost',fallback);
  const scene=new T.Scene();
  const camera=new T.OrthographicCamera(-1,1,1,-1,1,2100);
  camera.position.set(0,650,550);
  const control=new T.OrbitControls(camera,canvas);
  control.screenSpacePanning=false;
  control.maxPolarAngle=Math.PI*.424;
  control.minPolarAngle=.0001;
  control.rotateSpeed=.72;
  control.panSpeed=.85;
  control.zoomSpeed=1.4;
  control.maxZoom=50;
  control.listenToKeyEvents(canvas);
  const loader=new T.GLTFLoader().setMeshoptDecoder(T.MeshoptDecoder);
  const gltf=await loader.loadAsync('./nabari.glb',e=>{
    if(e.total)$('busy').querySelector('progress').value=95*e.loaded/e.total;
  });
  if(document.body.classList.contains('failed')){renderer.dispose();return}
  const model=gltf.scene;
  scene.add(model);
  // Nothing moves in the model; shadow maps only need to be rendered once.
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false; renderer.shadowMap.needsUpdate=true;
  const sun=new T.DirectionalLight(0xfff3dc,2.12);
  sun.position.set(-230,485,258);sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-355,right:355,top:325,bottom:-325,near:40,far:1050});
  sun.shadow.camera.updateProjectionMatrix();
  const size=Math.min(renderer.capabilities.maxTextureSize,narrow.matches?2048:4096);
  sun.shadow.mapSize.set(size,size);sun.shadow.bias=-.00009;sun.shadow.normalBias=.11;
  scene.add(sun,new T.HemisphereLight(0xf1f8ff,0xe0dccb,1.84));
  const base=new T.Mesh(new T.PlaneGeometry(1800,1800),new T.ShadowMaterial({opacity:.125}));
  base.rotation.x=-Math.PI/2;base.position.y=-21.5;base.receiveShadow=true;scene.add(base);
  const outline=[];
  model.updateMatrixWorld(true);
  model.traverse(o=>{
    if(!o.isMesh)return;
    o.castShadow=o.receiveShadow=true;
    if(o.material.name==='模型台・深緑'||o.material.name==='基盤・砂岩'){
      const pos=o.geometry.attributes.position;
      for(let i=0;i<pos.count;i++)outline.push(new T.Vector3().fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld));
    }
  });
  const V=T.Vector3, rad=Math.PI/180;
  const markerOrder=['本館','1号館','2号館','正門','第1グラウンド','体育館','第2グラウンド','図書館','高専会館','テニスコート','4号館','3号館','学生会館','武道館','雨天練習場'];
  for(const p of spots){
    p.point=new V(p.x,p.y,p.z);
    const b=p.tag=document.createElement('button');
    b.textContent=p.name;b.className='tag';b.style.setProperty('--dot',colors[p.group][2]);
    b.onclick=()=>select(p);b.tabIndex=-1;
    $('markers').append(b);
    p.bw=b.offsetWidth||p.name.length*12+20;
  }
  const ranked=markerOrder.map(name=>spots.find(p=>p.name===name));
  let w,h,frame=0,motion=null,userMoved=false;
  const clamp=T.MathUtils.clamp;
  const az=()=>control.getAzimuthalAngle(),polar=()=>control.getPolarAngle();
  function markers(){
    const candidates=camera.zoom>2.3?ranked.concat(spots.filter(p=>!ranked.includes(p))):ranked;
    const sorted=selected?[selected,...candidates.filter(p=>p!==selected)]:candidates;
    const taken=[];
    const block=(x,y,r,b)=>taken.push([x,y,r,b]);
    block(w-82,0,w,85);block(w-74,h-(narrow.matches?231:171),w,h);
    if(narrow.matches)block(0,0,169,66);
    if(selected)block(0,narrow.matches?64:0,295,narrow.matches?118:74);
    if(labels){
      for(const p of spots){ p.tag.hidden=true; p.tag.classList.toggle("selected",p===selected) }
      for(const p of sorted){
        const focus=selected===p;
        const at=p.point.clone().project(camera),x=(at.x+1)*w/2,y=(1-at.y)*h/2;
        if(x<6+p.bw/2||x>w-6-p.bw/2||y<47||y>h-7)continue;
        if(selected&&!focus&&camera.zoom>6&&!userMoved)continue;
        for(const lift of (focus?[25,14]:[17,39,62])){
          const top=y-lift-27,left=x-p.bw/2;
          if(top<6||top>h-104)continue;
          // Reserve both the pill and its leader so no line cuts another name.
          if(taken.some(([l,t,r,b])=>top-5<b && (
              (x+p.bw/2+5>l && left-5<r && top+32>t) ||
              (x+7>l && x-7<r && y+7>t))))continue;
          block(left,top,left+p.bw,top+29);block(x-6,top+27,x+6,y+6);
          p.tag.hidden=false;
          p.tag.style.left=Math.round(x)+'px';p.tag.style.top=Math.round(y-lift)+'px';
          p.tag.style.setProperty('--lift',lift+'px');break;
        }
      }
    }
    const north=9.5*rad-az();
    const turn=Math.atan2(Math.sin(-north),Math.cos(north)*Math.cos(polar()));
    $('north').querySelector('svg').style.transform='rotate('+turn+'rad)';
    const metres=600/camera.zoom/w;
    const tick=[.5,1,2,5,10,20,50,100,200,500].filter(v=>v/metres<=96).pop()||.5;
    $('meter').firstElementChild.textContent=tick+' m';
    $('meter').lastElementChild.style.width=tick/metres+'px';
  }
  function paint(){
    frame=0;
    if(motion){
      const m=motion,t=Math.min(1,(performance.now()-m.start)/m.time),k=t*t*(3-2*t);
      position(m.from.clone().lerp(m.to,k),m.a+k*m.da,m.p+(m.endP-m.p)*k,m.z*Math.pow(m.zoom/m.z,k));
      if(t===1)motion=null;else draw();
    }
    renderer.render(scene,camera);markers();
  }
  function draw(){if(!frame)frame=requestAnimationFrame(paint)}
  function position(target,angle,tilt,zoom){
    camera.position.setFromSpherical(new T.Spherical(850,tilt,angle)).add(target);
    control.target.copy(target);
    camera.zoom=clamp(zoom,control.minZoom,control.maxZoom);
    camera.updateProjectionMatrix();control.update();
  }
  function move(to,endA,endP,zoom,animate=true){
    motion=null;
    if(!animate||reduce.matches)position(to,endA,endP,zoom);
    else{
      const delta=endA-az();
      motion={from:control.target.clone(),to,a:az(),da:Math.atan2(Math.sin(delta),Math.cos(delta)),p:polar(),endP,z:camera.zoom,zoom:clamp(zoom,control.minZoom,control.maxZoom),start:performance.now(),time:580};
    }
    draw();
  }
  function interaction(){
    control.enableRotate=!topDown;
    control.mouseButtons.LEFT=topDown?T.MOUSE.PAN:T.MOUSE.ROTATE;
    control.touches.ONE=topDown?T.TOUCH.PAN:T.TOUCH.ROTATE;
  }
  function overview(angle,tilt){
    // Fit the actual outline, including the gate, for any screen aspect ratio.
    const right=new V(Math.cos(angle),0,-Math.sin(angle));
    const up=new V(-Math.cos(tilt)*Math.sin(angle),Math.sin(tilt),-Math.cos(tilt)*Math.cos(angle));
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    for(const v of outline){
      const x=v.dot(right),y=v.dot(up);
      x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
    }
    if(!outline.length)return [new V(9,0,26),.82*Math.min(1,h/w*1.45)];
    const edge= w<560?16:38, yPad=h<420?50:86;
    const k=Math.max((x1-x0)/(w-2*edge),(y1-y0+14)/Math.max(120,h-yPad*2));
    const to=right.multiplyScalar((x0+x1)/2).add(up.multiplyScalar((y0+y1)/2+5));
    to.addScaledVector(new V().setFromSpherical(new T.Spherical(1,tilt,angle)),-to.y/Math.cos(tilt));
    return [to,600/(k*w)];
  }
  function focus(animate=true){
    userMoved=false;interaction();
    const choice=selected||(area==='school'?{x:112,y:3.65,z:6.39,width:305,az:-24,polar:57}:
      area==='sport'?{x:152.35,y:1,z:55.04,width:221,az:-32,polar:49}:null);
    const portrait=h>w*1.18;
    const a=topDown?9.5*rad:(choice?choice.az:portrait?-74:-21)*rad;
    const p=topDown ? .0001 : (choice?choice.polar:portrait?31:43)*rad;
    if(choice){
      const span=choice.width*Math.max(.93,w/h*.64)*(topDown?1.08:1);
      const target=new V(choice.x,choice.y,choice.z);
      if(selected&&choice.glyph!=='stairs')target.y-=Math.max(0,choice.y-1)*.38;
      move(target,a,p,600/span,animate);
    }else{
      const [to,z]=overview(a,p);move(to,a,p,z,animate);
    }
  }
  function resize(){
    w=Math.max(1,host.clientWidth);h=Math.max(1,host.clientHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.8,Math.sqrt(3200000/(w*h))));
    renderer.setSize(w,h,false);
    camera.left=-300;camera.right=300;camera.top=300*h/w;camera.bottom=-camera.top;
    control.minZoom=Math.min(.62,.54*h/w);
    camera.updateProjectionMatrix();
    if(!userMoved)focus(false);
    draw();
  }
  function zoom(factor){
    motion=null;userMoved=true;
    camera.zoom=clamp(camera.zoom*factor,control.minZoom,control.maxZoom);
    camera.updateProjectionMatrix();draw();
  }
  control.addEventListener('change',()=>{
    const v=control.target;
    const bounded=new V(clamp(v.x,-258,285),clamp(v.y,-24,30),clamp(v.z,-145,221));
    if(!bounded.equals(v)){camera.position.add(bounded.clone().sub(v));v.copy(bounded)}
    draw();
  });
  control.addEventListener('start',()=>{motion=null;userMoved=true});
  const ray=new T.Raycaster();
  let tap;
  canvas.addEventListener('pointerdown',e=>{tap=e.isPrimary&&e.button===0?[e.clientX,e.clientY]:null});
  canvas.addEventListener('pointermove',e=>{if(tap&&Math.hypot(tap[0]-e.clientX,tap[1]-e.clientY)>6)tap=null});
  canvas.addEventListener('pointercancel',()=>{tap=null});
  canvas.addEventListener('pointerup',e=>{
    if(!tap)return;tap=null;
    const rect=canvas.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2((e.clientX-rect.left)/w*2-1,1-(e.clientY-rect.top)/h*2),camera);
    const hit=ray.intersectObject(model,true)[0];if(!hit)return;
    const v=hit.point;
    let best=null,score=1;
    for(const spot of spots){
      const dist=Math.hypot(spot.x-v.x,spot.z-v.z)/clamp(spot.width*.23,8,65);
      if(dist<score){best=spot;score=dist}
    }
    if(best)select(best);
  });
  view={focus,zoom,draw,
    north:()=>{userMoved=true;move(control.target.clone(),9.5*rad,polar(),camera.zoom)},
    mode:()=>{
      interaction();
      if(!userMoved)focus();
      else move(control.target.clone(),topDown?9.5*rad:-21*rad,topDown ? .0001 : 43*rad,camera.zoom);
    }};
  resize();
  new ResizeObserver(resize).observe(host);
  clearTimeout(timeout);
  requestAnimationFrame(()=>{$('busy').hidden=true});
}
start().catch(error=>{clearTimeout(timeout);console.error('キャンパスマップ',error);fallback()});
