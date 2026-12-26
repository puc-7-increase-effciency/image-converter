// 画面の動き。変換そのものは worker.js（同じサイト・同じ端末内の別スレッド）が行う。画像を外部へ送る処理はない
import {T} from './i18n.js?v=83fc8c2686';
import {RAW} from './image.js?v=105240ac60';
// 変換ペアのページ：[URLの名前, 変換元, 変換先]。build.mjs も同じ表を使う。説明文は i18n.js の b1〜b27（この並び順）
const PAIRS=[['heic-to-jpg','HEIC','JPG'],['webp-to-jpg','WebP','JPG'],['webp-to-png','WebP','PNG'],['png-to-jpg','PNG','JPG'],['jpg-to-png','JPG','PNG'],['avif-to-jpg','AVIF','JPG'],['png-to-webp','PNG','WebP'],['heic-to-png','HEIC','PNG'],['heif-to-jpg','HEIF','JPG'],['jpg-to-webp','JPG','WebP'],['png-to-ico','PNG','ICO'],['jpg-to-ico','JPG','ICO'],['svg-to-png','SVG','PNG'],['svg-to-jpg','SVG','JPG'],['avif-to-png','AVIF','PNG'],['tiff-to-jpg','TIFF','JPG'],['bmp-to-jpg','BMP','JPG'],['gif-to-png','GIF','PNG'],['gif-to-webp','GIF','WebP'],['webp-to-gif','WebP','GIF'],['raw-to-jpg','RAW','JPG'],['cr2-to-jpg','CR2','JPG'],['cr3-to-jpg','CR3','JPG'],['nef-to-jpg','NEF','JPG'],['arw-to-jpg','ARW','JPG'],['jxl-to-png','JXL','PNG'],['jxl-to-jpg','JXL','JPG']];
const $=id=>document.getElementById(id),root=document.documentElement,KEY='image-converter';
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
let saved={};try{saved=JSON.parse(localStorage.getItem(KEY))||{}}catch{}
const match=tag=>{
  const p=String(tag||'').toLowerCase().split(/[-_]/);
  if(p[0]==='zh')return p.includes('hant')||!p.includes('hans')&&p.some(x=>/^(tw|hk|mo)$/.test(x))?'zh-TW':'zh-CN';
  const b=p[0]==='in'?'id':p[0];
  return Object.hasOwn(T,b)?b:null;
};
const detect=()=>{for(const l of navigator.languages?.length?navigator.languages:[navigator.language]){const m=match(l);if(m)return m}return'en'};
let chosen=match(saved.lang)||'';                                  // 手動で選んだ言語だけを保存する
let pick=match(root.dataset.lang)||chosen,lang='en';
const base=new URL(root.dataset.base||'./',location.href),slug=root.dataset.pair||'',no=PAIRS.findIndex(p=>p[0]===slug),page=PAIRS[no];
const t=(k,v={})=>{v={a:page?.[1],b:page?.[2],...v};return T[lang][k].replace(/\{(\w)\}/g,(_,x)=>v[x])};
if(page){$('title').dataset.t='pair';$('body').dataset.t='b'+(no+1);$('about').hidden=false}

const UNIT={fr:['o','Ko','Mo'],ru:['Б','КБ','МБ'],uk:['Б','КБ','МБ'],ar:['بايت','كيلوبايت','ميغابايت'],fa:['بایت','کیلوبایت','مگابایت']};
const fmt=(n,d=0)=>{try{return new Intl.NumberFormat(lang,{maximumFractionDigits:d}).format(n)}catch{return n.toFixed(d)}};
const size=n=>{const u=UNIT[lang]||['B','KB','MB'];return n<1000?fmt(n)+' '+u[0]:n<999500?fmt(n/1000,n<99950?1:0)+' '+u[1]:fmt(n/1e6,2)+' '+u[2]};   // 1KB=1000バイト（圧縮ツールと同じ）

const kname=kb=>(kb>=1000?kb/1000:kb)+(/^(en|ja|zh|ko)/.test(lang)?'':' ')+(UNIT[lang]||['B','KB','MB'])[kb>=1000?2:1];
const NAME={jpg:'JPG',png:'PNG',webp:'WebP',avif:'AVIF',jxl:'JXL',gif:'GIF',bmp:'BMP',tiff:'TIFF',ico:'ICO',heic:'HEIC',svg:'SVG',raw:'RAW'};

// ---- 設定
const FMTS=['jpg','png','webp','avif','jxl','gif','bmp','tiff','ico'],LOSSY=/^(jpg|webp|avif|jxl)$/,SIZED=/^(jpg|png|webp|avif|jxl)$/;   // 画質を選べる形式／容量の上限を指定できる形式
const NUM={q:[1,100,85],kb:[2,100000,100],pct:[1,100,50],w:[1,20000,0],h:[1,20000,0],rstart:[0,999999,1]};
const read=k=>{const s=$(k).value.trim(),v=Math.round(+s),[lo,hi]=NUM[k];return s&&Number.isFinite(v)&&v>=lo&&v<=hi?v:null};
const inUse=()=>[...new Set([$('fmt').value,...items.map(i=>i.fmt).filter(Boolean)])];   // 全体の形式と、画像ごとに選んだ形式
function options(){ // 入力の途中で値が正しくないときは null（その間は変換し直さない）
  const used=inUse(),o={fmt:$('fmt').value,strip:$('strip').checked,rs:$('rs').value,bg:$('bg').value,q:read('q'),keep:$('keep').checked,lim:$('lim').checked&&used.some(f=>SIZED.test(f))};
  if(o.lim&&(o.kb=read('kb'))==null)return null;
  if(o.rs==='pct'&&(o.pct=read('pct'))==null)return null;
  if(o.rs==='box'){for(const k of['w','h']){o[k]=read(k);if(o[k]==null&&$(k).value.trim())return null}if(!o.w&&!o.h)return null}
  return o;
}
function want(it){ // この画像に使う設定。関係のない項目は入れない（変えても変換し直さずに済む）
  const f=it.fmt||opt.fmt,o={fmt:f,strip:opt.strip,rs:f==='ico'?'none':opt.rs};
  if(opt.lim&&SIZED.test(f)){o.kb=opt.kb;o.keep=opt.keep}else if(LOSSY.test(f))o.q=opt.q;
  if(f==='jpg'||f==='bmp')o.bg=opt.bg;
  if(o.rs==='pct')o.pct=opt.pct;
  if(o.rs==='box'){o.w=opt.w;o.h=opt.h}
  return o;
}
function apply(s){
  if(FMTS.includes(s.fmt))$('fmt').value=s.fmt;
  for(const k of['q','kb'])if(Number.isInteger(s[k])&&s[k]>=NUM[k][0]&&s[k]<=NUM[k][1])$(k).value=s[k];
  if(/^#[0-9a-f]{6}$/i.test(s.bg))$('bg').value=s.bg;
  for(const k of['strip','lim','keep'])if(typeof s[k]==='boolean')$(k).checked=s[k];
  $('qn').value=$('q').value;
}
function store(){ // 記憶するのは設定と言語だけ（画像やファイル名は記憶しない）。変換ペアのページの設定は、総合ページの設定を上書きしない
  if(!page)saved.settings={fmt:$('fmt').value,q:+$('q').value,bg:$('bg').value,strip:$('strip').checked,lim:$('lim').checked,kb:read('kb')??100,keep:$('keep').checked};
  try{localStorage.setItem(KEY,JSON.stringify({lang:chosen,settings:saved.settings}))}catch{}
}
function view(){
  const used=inUse(),r=$('rs').value,lim=$('lim').checked;
  document.querySelectorAll('[data-for]').forEach(e=>e.hidden=!e.dataset.for.split(' ').some(f=>used.includes(f))||e.dataset.lim!=null&&(e.dataset.lim==='1')!==lim);
  document.querySelectorAll('[data-rs]').forEach(e=>e.hidden=!e.dataset.rs.split(' ').includes(r));
  document.querySelectorAll('[data-rn]').forEach(e=>e.hidden=e.dataset.rn!==$('rn').value);
  $('keephint').dataset.t=$('keep').checked?'keephint':'limhint';$('keephint').textContent=t($('keephint').dataset.t);
  for(const b of $('chips').children)b.setAttribute('aria-pressed',b.dataset.kb===$('kb').value);
}
let opt,valid=true,timer;
const fresh=it=>valid&&it.key===JSON.stringify(want(it));             // 出ている結果が、いまの設定で作ったものか（違う間は保存させない）
function changed(){
  view();const o=options();valid=!!o;
  if(o){opt=o;store()}
  clearTimeout(timer);
  items.forEach(label);locks();
  if(o)timer=setTimeout(sync,350);
}
$('set').addEventListener('input',e=>{
  if(/^r(n|name|start|pre|suf)$/.test(e.target.id)){view();names();return}   // ファイル名だけの変更では、変換し直さない
  if(e.target.id==='q')$('qn').value=$('q').value;
  if(e.target.id==='qn'){const v=+e.target.value;if(!Number.isInteger(v)||v<1||v>100)return;$('q').value=v}
  changed();
});
$('set').addEventListener('change',e=>{                             // 欄を離れたら、正しい範囲の値に直す
  const k=e.target.id;
  if(k==='qn')e.target.value=$('q').value;
  else if(NUM[k]&&k!=='q'&&read(k)==null){
    const[lo,hi,def]=NUM[k],s=e.target.value.trim(),both=(k==='w'||k==='h')&&!$('w').value.trim()&&!$('h').value.trim();
    e.target.value=s?Math.min(hi,Math.max(lo,Math.round(+s)||lo)):both?1920:def||'';
    if(k==='rstart')names();else changed();
  }
});
$('chips').onclick=e=>{const b=e.target.closest('button');if(b){$('kb').value=b.dataset.kb;changed()}};

// ---- 変換の順番待ち
const items=[],pool=[],MAX=Math.max(1,Math.min(4,(navigator.hardwareConcurrency||2)>>1));
// 同時に扱う画素数の合計の上限（1画素あたり数十バイトのメモリーを使う）。1枚だけなら、上限を超えていても処理する
const SMALL=(navigator.deviceMemory||8)<=4||matchMedia('(pointer:coarse)').matches,ROOM=SMALL?16e6:50e6,HEAVY=SMALL?16e6:30e6;
// 1枚の上限。画像を展開する前に、ファイルの大きさと、先頭に書かれた寸法で確かめる。file：バイト数、px：画素数、heavy：ImageMagickで開く形式の画素数、anim：全コマの画素数の合計、view：比較画面の画素数
const LIM=SMALL?{file:6e7,px:5e7,heavy:2.5e7,anim:6e7,view:6e6}:{file:5e8,px:1e8,heavy:1e8,anim:2.5e8,view:2.5e7};
async function probe(it){ // 展開する前に大きさを調べ、上限を超えるものには it.bad を付ける。返り値は、同時処理の計算に使う画素数の目安
  if(it.file.size>LIM.file){it.bad='big';return 0}
  const n=await dims(it);
  if(n>LIM.px)it.bad='big';                                            // 寸法が先頭に書かれていない形式（TIFF・JXLなど）は、worker.js が展開の前に調べる
  return n?n*(it.many||1):RAW.test(it.file.name)?Math.min(ROOM,it.file.size):ROOM;
}
async function dims(it){ // 先頭の情報だけから画素数を読む。分からなければ 0
  const f=it.file,at=async(p,n)=>new DataView(await f.slice(p,p+n).arrayBuffer());
  try{
    const head=new Uint8Array(await f.slice(0,65536).arrayBuffer()),v=new DataView(head.buffer),n=v.getUint32(0),text=new TextDecoder().decode(head.subarray(0,4096)).replace(/^\uFEFF/,'').trimStart();
    if(text[0]==='<'&&(/<svg[\s>]/i.test(text)||/\.svg$/i.test(f.name)||f.type==='image/svg+xml')){it.svg=true;return 4e6}
    if(RAW.test(f.name))return 0;
    if(n===0x89504e47)return v.getUint32(16)*v.getUint32(20);
    if(n>>>8===0x474946){it.many=f.size>1e6?20:4;return v.getUint16(6,true)*v.getUint16(8,true)}   // 動く画像はコマ数の分も見込む
    if(n>>>16===0x424d)return Math.abs(v.getInt32(18,true)*v.getInt32(22,true));
    if(n===0x100)return 1e5;
    if(n===0x52494646){
      const k=v.getUint32(12);
      if(k===0x56503858){if(v.getUint8(20)&2)it.many=20;return((v.getUint32(24,true)&0xffffff)+1)*((v.getUint32(26,true)>>>8)+1)}
      if(k===0x5650384c){const b=v.getUint32(21,true);return((b&0x3fff)+1)*((b>>>14&0x3fff)+1)}
      if(k===0x56503820)return(v.getUint16(26,true)&0x3fff)*(v.getUint16(28,true)&0x3fff);
    }
    if(v.getUint32(4)===0x66747970){ // HEIC・AVIF：大きさの書かれた ispe のうち、最も大きいもの
      let m=0;for(let p=8;p+16<=head.length;p++)if(head[p]===0x69&&v.getUint32(p)===0x69737065)m=Math.max(m,v.getUint32(p+8)*v.getUint32(p+12));
      if(m)return m;
    }
    if(n>>>8===0xffd8ff)for(let p=2,i=0;i<500;i++){                   // JPEGは、EXIFなどを飛ばしながら大きさの書かれた場所を探す
      const s=await at(p,9),m=s.getUint8(1);
      if(s.getUint8(0)!==255)break;
      if(m===255){p++;continue}
      if(m>=0xC0&&m<=0xCF&&m!==0xC4&&m!==0xC8&&m!==0xCC)return s.getUint16(5)*s.getUint16(7);
      p+=2+s.getUint16(2);
    }
  }catch{}
  return 0;
}
async function drawSvg(file,o){ // SVGは仕上がりの大きさで直接描くので、拡大してもぼやけない。img として開くため、中のスクリプトは動かない
  const fail=code=>Object.assign(new Error(code),{code});
  const doc=new DOMParser().parseFromString(await file.text(),'image/svg+xml'),s=doc.documentElement;
  if(s.localName!=='svg'||doc.querySelector('parsererror'))throw fail('broken');
  const len=k=>{const m=/^\s*(\d*\.?\d+(?:e[+-]?\d+)?)\s*(px|pt|pc|mm|cm|in|em|rem)?\s*$/i.exec(s.getAttribute(k)||'');return m?m[1]*({pt:4/3,pc:16,mm:96/25.4,cm:96/2.54,in:96,em:16,rem:16}[m[2]?.toLowerCase()]||1):0};
  const vb=(s.getAttribute('viewBox')||'').trim().split(/[\s,]+/).map(Number),ok=vb.length===4&&vb[2]>0&&vb[3]>0;
  let W=len('width'),H=len('height');
  if(!W&&!H){W=ok?vb[2]:300;H=ok?vb[3]:150}else if(!W)W=ok?H*vb[2]/vb[3]:H;else if(!H)H=ok?W*vb[3]/vb[2]:W;
  const k=o.fmt==='ico'?256/Math.max(W,H):o.rs==='pct'?o.pct/100:o.rs==='box'?Math.min(o.w?o.w/W:Infinity,o.h?o.h/H:Infinity):1;
  const w=Math.max(1,Math.round(W*k)),h=Math.max(1,Math.round(H*k));
  if(w*h>LIM.px)throw fail('big');
  if(!ok)s.setAttribute('viewBox',`0 0 ${W} ${H}`);
  s.setAttribute('width',w);s.setAttribute('height',h);
  const u=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)],{type:'image/svg+xml'})),img=new Image(w,h);
  try{
    img.src=u;try{await img.decode()}catch{throw fail('broken')}
    const c=el('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(img,0,0,w,h);
    return{bmp:await createImageBitmap(c),W:Math.max(1,Math.round(W)),H:Math.max(1,Math.round(H))};
  }finally{URL.revokeObjectURL(u)}
}
const usable=typeof OffscreenCanvas==='function'&&typeof createImageBitmap==='function'&&typeof WebAssembly==='object'&&typeof DecompressionStream==='function';
let nextId=1;
const workerUrl=()=>new URL('worker.js'+(root.dataset.v?'?v='+root.dataset.v:''),base);
function spawn(){
  const w={th:new Worker(workerUrl(),{type:'module'}),it:null};
  w.end=(res,err,dead)=>{
    const it=w.it;w.it=null;
    if(dead||it?.px>=HEAVY)drop1(w);                                 // 大きな画像のあとは作り直して、広がったメモリーを返す
    if(it){it.state=res?'ok':'err';it.load=false;it.res=res||null;it.err=err;row(it)}
    totals();pump();
  };
  w.th.onmessage=({data:d})=>{if('load'in d){if(w.it){w.it.load=d.load;row(w.it)}}else w.end(d.res,d.err,d.dead)};
  w.th.onerror=e=>{e.preventDefault?.();w.end(null,e.message?'big':'net',true)};
  pool.push(w);return w;
}
function pump(){
  if(!valid)return;
  for(const it of items){
    if(it.state!=='wait')continue;
    if(it.px==null)return;                                             // 大きさを調べ終わると、また呼ばれる
    if(it.bad){it.state='err';it.err=it.bad;row(it);continue}
    const busy=pool.filter(x=>x.it);
    if(busy.length&&busy.reduce((s,x)=>s+x.it.px,it.px)>ROOM)return;   // 前の画像が終わるのを待つ（順番は変えない）
    const w=pool.find(x=>!x.it)||(pool.length<MAX?spawn():null);if(!w)return;
    const o=want(it),live=()=>pool.includes(w)&&w.it===it;
    w.it=it;it.o=o;it.key=JSON.stringify(o);it.state='run';row(it);
    if(it.svg)drawSvg(it.file,o).then(svg=>live()?w.th.postMessage({id:it.id,o,svg,lim:LIM},[svg.bmp]):svg.bmp.close(),e=>live()&&w.end(null,e.code==='broken'?'broken':'big'));
    else w.th.postMessage({id:it.id,file:it.file,o,lim:LIM});
  }
}
const drop1=w=>{w.th.terminate();const i=pool.indexOf(w);if(i>=0)pool.splice(i,1)};
function sync(){ // いまの設定と違う設定で作った画像だけを、変換し直す
  if(!valid)return;
  for(const it of items){
    if(it.state==='wait'||fresh(it))continue;
    const w=pool.find(w=>w.it===it);if(w)drop1(w);                     // 途中の処理は古い設定なので打ち切る
    it.state='wait';it.load=false;it.res=null;row(it);
  }
  totals();pump();
}
function add(files){
  if(!usable)return;
  for(const file of files){const it={id:nextId++,file,state:'wait',res:null,fmt:''};items.push(it);row(it);probe(it).then(n=>{it.px=n;pump();totals()})}
  totals();
}
function remove(it){
  const w=pool.find(w=>w.it===it);if(w)drop1(w);
  items.splice(items.indexOf(it),1);it.li.remove();if(it.thumb)URL.revokeObjectURL(it.thumb);
  if(it.fmt)changed();                                                 // この画像だけの形式だったなら、設定の欄も戻す
  totals();pump();
}

// ---- 結果の表示
const change=(a,b)=>{const p=a?Math.round((b/a-1)*100):0;return(p>0?'+':p<0?'\u2212':'')+fmt(Math.abs(p))+'%'};
const arrow=()=>root.dir==='rtl'?' ← ':' → ';
const sizes=(box,a,b)=>box.append(el('bdi','',size(a)),arrow(),el('bdi','',size(b)),'  ',Object.assign(el('bdi','pct',change(a,b)),{dir:'ltr'}));
const WARN=/^(first|miss|noexif)$/;
function build(it){ // 行の骨組みは一度だけ作る（作り直すと、開いている選択欄が閉じてしまう）
  const f=it.file,li=it.li=$('list').appendChild(el('li')),p=it.ui={};
  p.th=el('span','th');p.nm=el('div','nm',f.name);p.nm.dir='auto';p.nm.title=f.name;p.info=el('div');p.out=el('p','nt');p.out.dir='auto';
  const mid=el('div');mid.style.minWidth=0;mid.append(p.nm,p.info,p.out);
  p.sel=el('select');p.sel.append(...['',...FMTS].map(v=>{const o=el('option','',NAME[v]||'');o.value=v;return o}));
  p.sel.onchange=()=>{it.fmt=p.sel.value;changed()};
  const btn=(fn,cls='')=>{const b=el('button',cls);b.type='button';b.onclick=fn;return b};
  p.cmp=btn(()=>compare(it));p.dl=btn(()=>save(it.res.blob,names().get(it)));p.x=btn(()=>remove(it),'x');p.x.textContent='×';
  const act=el('div','act');act.append(p.sel,p.cmp,p.dl,p.x);
  li.append(p.th,mid,act);
}
function label(it){it.ui.sel.options[0].textContent=t('as',{f:NAME[opt.fmt]})}
function row(it){
  if(!it.li)build(it);
  const p=it.ui,f=it.file,r=it.res,st=el('div','st nums'),box=[st];
  it.li.className=it.state==='run'?'run':'';
  if(r?.thumb&&!it.thumb){it.thumb=URL.createObjectURL(r.thumb);p.th.style.backgroundImage=`url("${it.thumb}")`}
  if(r){
    sizes(st,f.size,r.blob.size);
    const px=r.W===r.w&&r.H===r.h?`${r.w} × ${r.h} px`:`${r.W} × ${r.H} → ${r.w} × ${r.h} px`;
    const d=el('p','nt nums');d.append(Object.assign(el('bdi','',`${NAME[r.from]} → ${NAME[r.fmt]} · ${px}`),{dir:'ltr'}));box.push(d);
    if(r.note)box.push(el('p','nt'+(WARN.test(r.note)?' warn':''),t(r.note)));
  }else if(it.state==='err'){st.textContent=size(f.size);box.push(el('p','nt bad',t(it.err)))}
  else{
    st.textContent=size(f.size)+' · '+t(it.state==='run'?it.load?'load':'work':'wait');
    if(it.state==='run'){const bar=el('div','bar');bar.append(el('i'));box.push(bar)}
  }
  p.info.replaceChildren(...box);
  label(it);p.sel.setAttribute('aria-label',t('fmt')+': '+f.name);
  for(const[b,k]of[[p.cmp,'cmp'],[p.dl,'dl'],[p.x,'rm']]){if(b!==p.x)b.textContent=t(k);b.setAttribute('aria-label',t(k)+': '+f.name)}
  p.sel.hidden=p.cmp.hidden=p.dl.hidden=it.state==='err';p.cmp.disabled=!r;p.dl.disabled=!r||!fresh(it);
}
function locks(){ // 保存ボタンは、いまの設定での変換が終わったものだけ押せる
  for(const it of items)it.ui.dl.disabled=!it.res||!fresh(it);
  $('zip').disabled=!items.some(i=>i.res)||items.some(i=>i.state==='wait'||i.state==='run'||i.res&&!fresh(i));
}
function totals(){
  const ok=items.filter(i=>i.res),done=items.filter(i=>i.state==='ok'||i.state==='err').length;
  $('res').hidden=!items.length;$('drop').classList.toggle('small',!!items.length);
  $('count').textContent=t('count',{n:fmt(done),m:fmt(items.length)});
  locks();names();
  $('total').textContent='';
  if(ok.length>1){const d=el('div','sub',t('total')+': ');sizes(d,ok.reduce((s,i)=>s+i.file.size,0),ok.reduce((s,i)=>s+i.res.blob.size,0));$('total').append(d)}
}

// ---- 保存（この端末に書き出すだけ）
const EXT=/\.(jpe?g|jfif|png|webp|hei[cf]|avif|gif|bmp|tiff?|ico|svg|jxl)$/i;
function names(){ // 保存するときの名前（ZIPの中も同じ）。変えたときは、行にも表示する。同じ名前には (2) などを付ける
  const m=$('rn').value,ok=items.filter(i=>i.state!=='err'),start=read('rstart')??1,pad=Math.max(3,String(start+ok.length-1).length),map=new Map(),used=new Set();
  ok.forEach((it,i)=>{
    const stem=it.file.name.replace(RAW,'').replace(EXT,''),ext=it.res?.fmt||it.fmt||opt.fmt;
    let n=m==='seq'?($('rname').value.trim()?$('rname').value.trim()+'-':'')+String(start+i).padStart(pad,'0'):m==='add'?$('rpre').value+stem+$('rsuf').value:stem+(it.res?.from===ext?'-converted':'');   // 同じ形式なら、元のファイルと区別できる名前にする
    n=n.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').replace(/^\.+|[. ]+$/g,'')||'image';
    let k=n;for(let j=2;used.has((k+'.'+ext).toLowerCase());j++)k=`${n} (${j})`;
    used.add((k+'.'+ext).toLowerCase());map.set(it,k+'.'+ext);
  });
  for(const it of items)it.ui.out.textContent=m!=='keep'&&map.has(it)?'→ '+map.get(it):'';
  return map;
}
function save(blob,name){
  const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);
}
function zipBlob(list){ // 画像はほとんど縮まないので、無圧縮のZIPにまとめる。list は [名前, 中身, CRC32]
  const parts=[],dir=[],d=new Date(),time=d.getHours()<<11|d.getMinutes()<<5|d.getSeconds()>>1,day=d.getFullYear()-1980<<9|d.getMonth()+1<<5|d.getDate();
  let at=0,dl=0;
  for(const[name,blob,crc]of list){
    const n=new TextEncoder().encode(name),h=new DataView(new ArrayBuffer(30)),c=new DataView(new ArrayBuffer(46));
    const same=(v,o)=>{v.setUint16(o,20,true);v.setUint16(o+2,0x800,true);v.setUint16(o+6,time,true);v.setUint16(o+8,day,true);v.setUint32(o+10,crc,true);v.setUint32(o+14,blob.size,true);v.setUint32(o+18,blob.size,true);v.setUint16(o+22,n.length,true)};
    h.setUint32(0,0x04034b50,true);same(h,4);
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);same(c,6);c.setUint32(42,at,true);
    parts.push(h.buffer,n,blob);dir.push(c.buffer,n);at+=30+n.length+blob.size;dl+=46+n.length;
  }
  const e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054b50,true);e.setUint16(8,list.length,true);e.setUint16(10,list.length,true);e.setUint32(12,dl,true);e.setUint32(16,at,true);
  return new Blob([...parts,...dir,e.buffer],{type:'application/zip'});
}
$('zip').onclick=()=>{
  const map=names(),books=[[]];let sum=0;
  for(const it of items)if(it.res){
    if(sum+it.res.blob.size>3.5e9||books.at(-1).length>=60000){books.push([]);sum=0}   // ZIPの上限（4GB・65,535個）を超える分は次のZIPへ
    books.at(-1).push([map.get(it),it.res.blob,it.res.crc]);sum+=it.res.blob.size;
  }
  books.forEach((b,i)=>setTimeout(()=>save(zipBlob(b),`converted-images${books.length>1?'-'+(i+1):''}.zip`),i*800));
};

// ---- 比較。HEICやTIFFなどブラウザで表示できない形式もあるので、worker.js で画素に戻したものを描く
let shown=null,real=false,viewer=null;
const setPos=v=>{v=Math.min(100,Math.max(0,v));$('pos').value=v;$('pic').style.setProperty('--x',v+'%')};
function layout(){
  if(!shown?.W)return;
  const{W,H}=shown,s=$('stage'),k=real?1:Math.min(1,s.clientWidth/W,s.clientHeight/H);
  $('pic').style.width=Math.max(1,Math.floor(W*k))+'px';$('pic').style.height=Math.max(1,Math.floor(H*k))+'px';
  $('pic').classList.toggle('real',real);
  $('fitb').setAttribute('aria-pressed',!real);$('realb').setAttribute('aria-pressed',real);
}
function captions(){
  const{it,r}=shown;
  $('ca').textContent=`${t('before')} · ${NAME[r.from]} · ${size(it.file.size)} · ${r.W} × ${r.H}`;
  $('cb').textContent=`${t('after')} · ${NAME[r.fmt]} · ${size(r.blob.size)} · ${r.w} × ${r.h}`;
  $('ia').setAttribute('aria-label',t('before'));$('ib').setAttribute('aria-label',t('after'));
}
const wipe=()=>{for(const k of['ia','ib'])$(k).width=$(k).height=1};     // 大きなキャンバスのメモリーを返す
async function compare(it){
  const me=shown={it,r:it.res};real=false;
  if(SMALL)for(const w of pool.filter(w=>!w.it))drop1(w);               // 手の空いたWorkerのメモリーを先に返す
  $('cname').textContent=it.file.name;captions();wipe();$('wait').textContent='…';$('cmp').classList.add('busy');
  $('cmp').showModal();setPos(50);
  const stop=code=>{if(shown===me){$('wait').textContent=t(code)}};
  try{
    const svg=it.svg?await drawSvg(it.file,it.o):null;
    if(shown!==me){svg?.bmp.close();return}
    viewer=new Worker(workerUrl(),{type:'module'});
    viewer.onerror=()=>stop('net');
    viewer.onmessage=({data:d})=>{
      if(shown!==me)return;
      if('load'in d){$('wait').textContent=d.load?t('load'):'…';return}
      viewer.terminate();viewer=null;
      if(d.err)return stop(d.err);
      const{a,b,W,H}=d.view;
      for(const[k,i]of[['ia',a],['ib',b]]){const c=$(k);c.width=i.width;c.height=i.height;c.getContext('2d').drawImage(i,0,0);i.close()}
      Object.assign(me,{W,H});$('wait').textContent='';$('cmp').classList.remove('busy');layout();
    };
    viewer.postMessage({view:true,file:svg?null:it.file,svg,blob:me.r.blob,fmt:me.r.fmt,lim:LIM},svg?[svg.bmp]:[]);
  }catch(e){stop(e.code==='big'?'big':'broken')}
}
$('cmp').addEventListener('close',()=>{shown=null;viewer?.terminate();viewer=null;wipe()});
$('cclose').onclick=()=>$('cmp').close();
$('cmp').addEventListener('click',e=>{if(e.target===$('cmp'))$('cmp').close()});
$('fitb').onclick=()=>{real=false;layout()};
$('realb').onclick=()=>{real=true;layout();const s=$('stage');s.scrollLeft=(s.scrollWidth-s.clientWidth)/2;s.scrollTop=(s.scrollHeight-s.clientHeight)/2};
$('pos').oninput=()=>setPos(+$('pos').value);
const drag=e=>{const b=$('pic').getBoundingClientRect();setPos((e.clientX-b.left)/b.width*100)};
$('pic').onpointerdown=e=>{if(e.button)return;e.preventDefault();$('pic').setPointerCapture(e.pointerId);drag(e)};
$('pic').onpointermove=e=>{if($('pic').hasPointerCapture(e.pointerId))drag(e)};
addEventListener('resize',layout);

// ---- 画像の追加：選択・ドロップ（ページのどこでも可）・貼り付け
$('pick').onclick=()=>$('file').click();
$('file').onchange=()=>{add($('file').files);$('file').value=''};
let depth=0;const hasFiles=e=>e.dataTransfer?.types.includes('Files');
addEventListener('dragenter',e=>{if(hasFiles(e)){e.preventDefault();depth++;$('drop').classList.add('on')}});
addEventListener('dragleave',e=>{if(hasFiles(e)&&--depth<=0){depth=0;$('drop').classList.remove('on')}});
addEventListener('dragover',e=>{if(hasFiles(e)){e.preventDefault();e.dataTransfer.dropEffect='copy'}});
addEventListener('drop',e=>{if(!hasFiles(e))return;e.preventDefault();depth=0;$('drop').classList.remove('on');if(!$('cmp').open)add(e.dataTransfer.files)});
addEventListener('paste',e=>{const f=[...e.clipboardData?.files||[]].filter(f=>f.type.startsWith('image/'));if(f.length&&!$('cmp').open){e.preventDefault();add(f)}});
$('clear').onclick=()=>{for(const w of pool.filter(w=>w.it))drop1(w);for(const it of items)if(it.thumb)URL.revokeObjectURL(it.thumb);items.length=0;$('list').replaceChildren();changed();totals();$('pick').focus()};
addEventListener('beforeunload',e=>{if(items.some(i=>i.state==='run'||i.state==='wait'))e.preventDefault()});

// ---- 言語
const here=(l,f)=>new URL((l?l.toLowerCase()+'/':'')+(f?f+'/':''),base).href;
function translate(){
  lang=pick||detect();
  root.lang=lang;root.dir=/^(ar|fa)$/.test(lang)?'rtl':'ltr';
  document.querySelectorAll('[data-t]').forEach(e=>e.textContent=t(e.dataset.t));
  document.querySelectorAll('[data-a]').forEach(e=>e.setAttribute('aria-label',t(e.dataset.a)));
  document.title=t($('title').dataset.t);
  const o=(v,s)=>{const e=el('option','',s);e.value=v;return e},a=T[detect()];
  $('lang').replaceChildren(o('',`${a.auto} (${a.name})`),...Object.entries(T).map(([k,v])=>o(k,v.name)));
  $('lang').value=pick;
  $('feat').querySelector('ul').replaceChildren(...PAIRS.map(([s,a,b])=>{const li=el('li'),x=el('a','',t('pair',{a,b}));x.href=here(pick,s);if(s===slug)x.setAttribute('aria-current','page');li.append(x);return li}));
  $('other').href=new URL('../image-compressor/'+(pick?pick.toLowerCase()+'/':''),base).href;
  $('chips').replaceChildren(...[20,50,100,200,500,1000].map(k=>{const b=el('button','',kname(k));b.type='button';b.dataset.kb=k;return b}));
  items.forEach(row);totals();view();if(shown)captions();
}
$('lang').onchange=e=>{ // ページを移動しないので、追加した画像はそのまま残る
  pick=chosen=e.target.value;
  translate();store();
  if(root.dataset.base)try{history.replaceState(null,'',here(pick,slug))}catch{}
};

apply(saved.settings&&typeof saved.settings==='object'?saved.settings:{});
if(page)apply({fmt:page[2].toLowerCase(),lim:false});
if(!usable){$('old').hidden=false;$('pick').disabled=true}
opt=options();
translate();
