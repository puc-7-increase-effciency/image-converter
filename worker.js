// 変換の本体（別スレッド）。画像はここへ渡され、端末の中だけで処理される。外部へ送る処理は持たない
// JPG・PNG・WebP などはブラウザの機能と小さなライブラリで処理し、HEIC・TIFF・AVIF・JXL・RAW・動く画像などのときだけ ImageMagick（約5.5MB）を読み込む
import {inspect,strip,addExif,crc32,bmp,ico,srgbProfile,upright,concat,quantize,indexedPng,hasExif} from './image.js?v=105240ac60';
const MIME={jpg:'image/jpeg',png:'image/png',webp:'image/webp',avif:'image/avif',gif:'image/gif',bmp:'image/bmp',tiff:'image/tiff',ico:'image/x-icon',jxl:'image/jxl'};
const FILL=/^(jpg|bmp)$/,EXIF=/^(jpg|png|webp|avif|jxl)$/;                  // 透明を扱えない保存形式／EXIFを残せる保存形式
class Stop extends Error{constructor(code){super(code);this.code=code}}  // code は翻訳表（i18n.js）の名前
const codec={};
const lazy=(k,f)=>codec[k]??=f().catch(e=>{codec[k]=null;throw e instanceof Stop?e:new Stop('net')});
const jpg=()=>lazy('jpg',()=>import('./lib/mozjpeg_enc.js').then(m=>m.default({noInitialRun:true})));
const webp=()=>lazy('webp',()=>import('./lib/webp_enc_simd.js').then(m=>m.default({noInitialRun:true})));
const oxi=()=>lazy('oxi',()=>import('./lib/squoosh_oxipng.js').then(async m=>{await m.default();return m}));
let say=()=>{};
const magick=()=>lazy('magick',async()=>{
  say(true);
  const[M,r]=await Promise.all([import('./lib/magick.js'),fetch(new URL('./lib/magick.wasm.gz?v=e53ea5f30a',import.meta.url))]);
  if(!r.ok)throw new Stop('net');
  let w=new Uint8Array(await r.arrayBuffer());                          // サーバーの設定によっては、ブラウザがすでに展開している
  if(w[0]===0x1f&&w[1]===0x8b)w=new Uint8Array(await new Response(new Blob([w]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  await M.initializeImageMagick(w);
  M.ResourceLimits.width=M.ResourceLimits.height=65535n;M.ResourceLimits.disk=0n;   // 壊れたファイルの極端な寸法や、メモリーに収まらない画像はエラーにする
  say(false);
  return M;
});
const JPG={baseline:false,arithmetic:false,progressive:true,optimize_coding:true,smoothing:0,color_space:3,quant_table:3,trellis_multipass:false,trellis_opt_zero:false,trellis_opt_table:false,trellis_loops:1,auto_subsample:true,chroma_subsample:2,separate_chroma_quality:false,chroma_quality:75};
const WEBP={target_size:0,target_PSNR:0,method:4,sns_strength:50,filter_strength:60,filter_sharpness:0,filter_type:1,partitions:0,segments:4,pass:1,show_compressed:0,preprocessing:0,autofilter:0,partition_limit:0,alpha_compression:1,alpha_filtering:1,alpha_quality:100,lossless:0,exact:0,image_hint:0,emulate_jpeg_size:0,thread_level:0,low_memory:0,near_lossless:100,use_delta_palette:0,use_sharp_yuv:0};

const ctxOf=(w,h)=>{
  const g=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
  if(!g)throw new Stop('big');
  g.fillStyle='#fff';g.fillRect(w-1,h-1,1,1);                          // 端末の上限を超えたキャンバスは、エラーにならず何も描けないことがある
  if(!g.getImageData(w-1,h-1,1,1).data[3])throw new Stop('big');
  g.clearRect(w-1,h-1,1,1);g.imageSmoothingQuality='high';
  return g;
};
// ブラウザが写真の向き（EXIF）を自動で直すかを、2×1画素の画像で一度だけ確かめる
let auto;
const autoRotates=()=>auto??=(async()=>{
  const g=ctxOf(2,1);g.fillRect(0,0,2,1);
  const b=new Uint8Array(await(await g.canvas.convertToBlob({type:'image/jpeg'})).arrayBuffer());
  const x=new Uint8Array([0x49,0x49,42,0,8,0,0,0,1,0,0x12,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0]);
  const i=await createImageBitmap(new Blob([b.subarray(0,2),new Uint8Array([255,0xE1,0,34,69,120,105,102,0,0]),x,b.subarray(2)],{type:'image/jpeg'}));
  return i.width===1;
})();
function draw(src,W,H,w,h,o,bg){ // W×H の元画像を w×h に描く。o は手で直す向き（1なら直さない）。bg は透明な部分の色
  let img=src,cw=W,ch=H;
  if(o>1){
    const g=ctxOf(W,H);g.setTransform(...{2:[-1,0,0,1,W,0],3:[-1,0,0,-1,W,H],4:[1,0,0,-1,0,H],5:[0,1,1,0,0,0],6:[0,1,-1,0,W,0],7:[0,-1,-1,0,W,H],8:[0,-1,1,0,0,H]}[o]);
    g.drawImage(src,0,0);img=g.canvas;
  }
  while(cw>w*2&&ch>h*2){const nw=cw>>1,nh=ch>>1,g=ctxOf(nw,nh);g.drawImage(img,0,0,nw,nh);img=g.canvas;cw=nw;ch=nh}   // 半分ずつ縮めて、ぎざぎざを防ぐ
  const g=ctxOf(w,h);
  if(bg){g.fillStyle=bg;g.fillRect(0,0,w,h)}
  g.drawImage(img,0,0,w,h);
  return g;
}
const pngOf=async c=>new Uint8Array(await(await c.convertToBlob({type:'image/png'})).arrayBuffer());

// ---- ImageMagick での読み書き。形式は中身から判定したものだけを明示して渡す
const FORMAT={heic:'Heic',avif:'Avif',tiff:'Tiff',ico:'Ico',bmp:'Bmp',gif:'Gif',webp:'WebP',jxl:'Jxl',raw:'Dng'};
const setOf=(M,type,more)=>new M.MagickReadSettings({format:M.MagickFormat[FORMAT[type]],...more});
const failed=e=>e instanceof Stop||e instanceof WebAssembly.RuntimeError||e instanceof RangeError?e:new Stop(/limit|exhausted|memory/i.test(e?.message)?'big':'broken');
function measure(M,b,type){ // 画素を展開せずに、枚数と大きさだけを読む
  const c=M.MagickImageCollection.create();
  try{c.ping(b,setOf(M,type));const f=c[0],p=f.page;return{n:c.length,w:Math.max(p.width||0,f.width),h:Math.max(p.height||0,f.height)}}catch(e){throw failed(e)}finally{c.dispose()}
}
async function decode(b,type,lim){ // 返り値 {bmp, exif, more}
  const M=await magick(),m=measure(M,b,type);
  if(m.w*m.h>lim.heavy){
    if(m.w*m.h<=lim.px&&/^(heic|avif)$/.test(type))try{return{bmp:await createImageBitmap(new Blob([b],{type:'image/'+type})),exif:null,more:false}}catch{}   // SafariはHEICを自分で開ける。そのほうがメモリーを使わない
    throw new Stop('big');
  }
  let r;
  try{
    r=M.ImageMagick.readCollection(b,setOf(M,type,type==='tiff'?{frameIndex:0,frameCount:1}:{}),c=>{
      let i=c[0];if(type==='ico')for(const x of c)if(x.width*x.height>i.width*i.height)i=x;
      i.autoOrient();
      const e=i.getProfile('exif')?.data;
      if(i.getColorProfile())i.transformColorSpace(new M.ColorProfile(srgbProfile()));
      if(i.colorSpace!==M.ColorSpace.sRGB)i.colorSpace=M.ColorSpace.sRGB;
      const w=i.width,h=i.height,d=i.getPixels(p=>p.toByteArray(0,0,w,h,'RGBA'));
      return{w,h,d:new Uint8ClampedArray(d),exif:e?.length?e.slice(e[0]===69&&e[1]===120?6:0):null,more:type!=='ico'&&(m.n>1||c.length>1)};
    });
  }catch(e){throw failed(e)}
  return{bmp:await createImageBitmap(new ImageData(r.d,r.w,r.h)),exif:r.exif,more:r.more};
}
async function viaMagick(p,fmt,q,exif){
  const M=await magick(),d=new Uint8Array(p.data.buffer);
  let solid=true;for(let i=3;i<d.length;i+=4)if(d[i]!==255){solid=false;break}
  return M.ImageMagick.read(d,new M.MagickReadSettings({format:M.MagickFormat.Rgba,width:p.width,height:p.height,depth:8}),i=>{
    if(solid)i.hasAlpha=false;
    if(fmt==='avif'){i.quality=Math.max(1,Math.round(q*.8));i.settings.setDefine('heic:speed','9')}   // AVIFは同じ数字でも高画質なので、JPGの感覚に合わせる
    if(fmt==='jxl'){i.quality=q;i.settings.setDefine('jxl:effort','3')}
    if(exif)i.setProfile('exif',concat([new Uint8Array([69,120,105,102,0,0]),upright(exif)]));
    if(fmt==='tiff')i.settings.compression=M.CompressionMethod.LZW;
    return i.write(M.MagickFormat[FORMAT[fmt]],x=>x.slice());
  });
}
async function animate(b,type,o,lim){ // 動くGIF・WebP・AVIFを、動きを保ったままGIF・WebPに変換する
  const M=await magick(),m=measure(M,b,type);
  if(m.w*m.h*m.n>lim.anim)throw new Stop('big');                        // 全コマを同時に展開するので、コマ数も掛けて確かめる
  try{
    return M.ImageMagick.readCollection(b,setOf(M,type),c=>{
      const page=c[0].page,W=page.width||c[0].width,H=page.height||c[0].height;
      c.coalesce();
      const k=scaleOf(o,W,H),w=Math.max(1,Math.round(W*k)),h=Math.max(1,Math.round(H*k));
      for(const i of c){if(w!==W||h!==H){const g=new M.MagickGeometry(w,h);g.ignoreAspectRatio=true;i.resize(g);i.resetPage()}if(o.strip)i.strip()}
      if(o.fmt==='gif')c.optimize();
      let out;
      for(const q of o.kb?[85,65,45,25,10]:[o.q??85]){
        for(const i of c)i.quality=q;
        const r=c.write(M.MagickFormat[FORMAT[o.fmt]],x=>x.slice());
        if(!out||r.length<out.length)out=r;
        if(o.kb&&out.length<=o.kb*1000)break;
      }
      return{out,W,H,w,h,note:o.kb&&out.length>o.kb*1000?'miss':''};
    });
  }catch(e){throw failed(e)}
}

async function encode(p,fmt,q,exif){
  if(/^(avif|jxl|gif|tiff)$/.test(fmt))return viaMagick(p,fmt,q,exif);
  if(fmt==='bmp')return bmp(p);
  let out;
  if(fmt==='png')out=(await oxi()).optimise_raw(p.data,p.width,p.height,p.width*p.height>4e6?1:2,false,true);
  else out=(await(fmt==='jpg'?jpg():webp())).encode(p.data,p.width,p.height,fmt==='jpg'?{...JPG,quality:q}:{...WEBP,quality:q});
  if(!out?.length)throw new Error('encode');
  out=out.slice();                                                     // WASMのメモリーから写し取る
  return exif?addExif(out,fmt,exif,p.width,p.height):out;
}
async function fit(p,fmt,max,keep,exif){ // 縦横はそのままで max バイト以下にする。返り値 [収まった結果 か null, 試した中の最小]。keep なら画質を限界まで下げる
  if(fmt==='png'){
    let min=p.width*p.height<=4e6?await encode(p,fmt,100,exif):null;
    if(min&&min.length<=max)return[min,min];
    for(const K of keep?[256,128,64,32,16,8,4,2]:[256,128,64,32]){
      let r=(await oxi()).optimise(indexedPng(quantize(p.data,p.width,p.height,K),p.width,p.height),p.width*p.height>4e6?1:2,false,false).slice();
      if(exif)r=addExif(r,fmt,exif,p.width,p.height);
      if(r.length<=max)return[r,r];
      if(!min||r.length<min.length)min=r;
      if(!keep&&r.length>max*3)break;
    }
    return[null,min];
  }
  let lo=keep?1:30,hi=95,best=await encode(p,fmt,lo,exif);
  if(best.length>max)return[null,best];
  for(let i=0;i<7&&hi-lo>1&&best.length<max*.96;i++){
    const q=lo+hi>>1,r=await encode(p,fmt,q,exif);
    if(r.length<=max){lo=q;if(r.length>best.length)best=r}else hi=q;
  }
  return[best,best];
}
const scaleOf=(o,W,H)=>Math.min(1,o.rs==='pct'?o.pct/100:o.rs==='box'?Math.min(o.w?o.w/W:1,o.h?o.h/H:1):1);

async function load(b,s,lim,wantExif){ // 画像を開く。返り値 {img, W, H, turn, exif, more}
  let img,exif=s.exif,more=s.animated;
  if(/^(jpg|png|webp|gif|bmp)$/.test(s.type)||s.type==='avif'&&!wantExif)
    try{img=await createImageBitmap(new Blob([b],{type:MIME[s.type]}))}catch{if(!/^(avif|bmp)$/.test(s.type))throw new Stop('broken')}
  if(!img){const d=await decode(b,s.type,lim);img=d.bmp;exif=d.exif;more||=d.more}
  const turn=s.type==='jpg'&&s.orient>1&&!await autoRotates()?s.orient:1,W=turn>4?img.height:img.width,H=turn>4?img.width:img.height;
  if(W*H>lim.px){img.close();throw new Stop('big')}
  return{img,W,H,turn,exif,more};
}
const bytesOf=async f=>{try{return new Uint8Array(await f.arrayBuffer())}catch{throw new Stop('broken')}};
const fromSvg=svg=>({img:svg.bmp,W:svg.bmp.width,H:svg.bmp.height,turn:1,exif:null,more:false});

async function run({file,o,svg,lim}){ // svg は画面側で描いた画像（SVGは別スレッドでは描けない）。大きさは指定どおりに描いてある
  let b,s={type:'svg'};const fmt=o.fmt;
  if(!svg){b=await bytesOf(file);s=inspect(b,file.name);if(!s)throw new Stop('unsup')}
  const src=svg?fromSvg(svg):await load(b,s,lim,!o.strip),{img,W:iW,H:iH,turn,more}=src;
  try{
    const k=svg||fmt==='ico'?1:scaleOf(o,iW,iH),w=Math.max(1,Math.round(iW*k)),h=Math.max(1,Math.round(iH*k));
    const th=Math.min(1,128/Math.min(iW,iH)),thumb=new Blob([await pngOf(draw(img,iW,iH,Math.max(1,Math.round(iW*th)),Math.max(1,Math.round(iH*th)),turn).canvas)],{type:MIME.png});
    const done=(out,x,y,note)=>({blob:new Blob([out],{type:MIME[fmt]}),crc:crc32(out),fmt,from:s.type,W:svg?.W||iW,H:svg?.H||iH,w:x,h:y,note,thumb});
    if(s.animated&&/^(gif|webp|avif)$/.test(s.type)&&/^(gif|webp)$/.test(fmt)){const r=await animate(b,s.type,o,lim);return{...done(r.out,r.w,r.h,r.note),W:r.W,H:r.H}}
    const exif=o.strip?null:src.exif;
    const note=more?'first':exif&&!EXIF.test(fmt)||!o.strip&&(s.type==='raw'||s.type==='tiff'&&hasExif(b))?'noexif':'';
    if(fmt==='ico'){
      const m=Math.max(iW,iH),list=[];
      for(const n of[16,32,48,64,128,256])if(n===16||n<=m)list.push([n,await pngOf(square(img,iW,iH,n,turn).canvas)]);
      const n=list.at(-1)[0];return done(ico(list),n,n,note);
    }
    const pixels=(x,y)=>draw(img,iW,iH,x,y,turn,FILL.test(fmt)?o.bg:'').getImageData(0,0,x,y);
    // 同じ形式で縦横も変えないときは、画質を落とさず付加情報だけを除いたものも候補にする
    const orig=fmt===s.type&&w===iW&&h===iH&&!s.animated&&/^(jpg|png|webp)$/.test(fmt)?o.strip?strip(b,s):b:null;
    if(!o.kb){
      const out=await encode(pixels(w,h),fmt,o.q,exif);
      return orig&&orig.length<=out.length?done(orig,w,h,'same'):done(out,w,h,note);
    }
    const max=o.kb*1000;                                                // 1KB=1000バイト（1024で数える提出先でも必ず収まる）
    if(orig&&orig.length<=max)return done(orig,w,h,'same');
    let x=w,y=h,small;
    for(let i=0;i<14;i++){
      const[r,least]=await fit(pixels(x,y),fmt,max,o.keep,exif);
      if(r)return done(r,x,y,note);
      small=[least,x,y];
      if(o.keep)break;                                                 // 縦横を変えない指定なら、ここまで
      const f=Math.min(.9,Math.max(.25,Math.sqrt(max/least.length)*.85)),nx=Math.max(1,Math.round(x*f)),ny=Math.max(1,Math.round(h*nx/w));
      if(nx<16||ny<8||nx===x)break;
      x=nx;y=ny;
    }
    return done(...small,'miss');
  }finally{img.close()}
}
function square(img,W,H,n,turn){ // 正方形の中央に、縦横比を保って置く
  const r=n/Math.max(W,H),x=Math.max(1,Math.round(W*r)),y=Math.max(1,Math.round(H*r)),g=ctxOf(n,n);
  g.drawImage(draw(img,W,H,x,y,turn).canvas,n-x>>1,n-y>>1);
  return g;
}
async function compare({file,blob,fmt,svg,lim}){ // 比較画面用に、変換前と変換後を画素に戻す。ブラウザで表示できない形式（HEIC・TIFF・RAWなど）も比べられる
  const open=async f=>{const b=await bytesOf(f),s=inspect(b,f.name);if(!s)throw new Stop('unsup');return load(b,s,lim)};
  const shrink=(w,h)=>Math.min(1,Math.sqrt(lim.view/(w*h)));
  const A=svg?fromSvg(svg):await open(file);let a,W=A.W,H=A.H;
  try{
    if(fmt==='ico'){W=H=Math.max(W,H);a=square(A.img,A.W,A.H,Math.max(1,Math.round(W*shrink(W,W))),A.turn)}
    else{const k=shrink(W,H);a=draw(A.img,W,H,Math.max(1,Math.round(W*k)),Math.max(1,Math.round(H*k)),A.turn)}
  }finally{A.img.close()}
  const B=await open(blob);
  try{const k=shrink(B.W,B.H),g=draw(B.img,B.W,B.H,Math.max(1,Math.round(B.W*k)),Math.max(1,Math.round(B.H*k)),B.turn);return{a:a.canvas.transferToImageBitmap(),b:g.canvas.transferToImageBitmap(),W,H}}finally{B.img.close()}
}
onmessage=async({data})=>{
  say=on=>postMessage({id:data.id,load:on});
  try{
    if(data.view){const v=await compare(data);postMessage({view:v},[v.a,v.b])}
    else postMessage({id:data.id,res:await run(data)});
  }catch(e){if(!(e instanceof Stop))console.error(e);const known=e instanceof Stop;postMessage({id:data.id,err:known?e.code:'big',dead:!known})}   // 想定外の失敗（メモリー不足など）では、呼び出し側がこのスレッドを作り直す
};
