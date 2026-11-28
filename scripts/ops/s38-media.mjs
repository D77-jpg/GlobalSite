import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../../server/demo/verona-media/', import.meta.url));
const reviewRoot = fileURLToPath(new URL('../../.cache/s38-media-scout/review-generated/', import.meta.url));
const manifestPath = join(root, 'manifest.json');
const presets = {
  hero: { ratio: [16, 9], width: 1920, minWidth: 1440, minHeight: 810, quality: 84, maxBytes: 440_000 },
  scene: { ratio: [16, 10], width: 1280, minWidth: 960, minHeight: 600, quality: 81, maxBytes: 260_000 },
  gallery: { ratio: [4, 3], width: 1200, minWidth: 800, minHeight: 600, quality: 81, maxBytes: 235_000 },
};
const inputOptions = { limitInputPixels: 65_000_000, failOn: 'warning' };
const skus = ['arc-one','arc-dual','arc-trio','serein-64','serein-83','frame-filter','rail-kit'];
const contextIds = ['home-hero','scene-cafe','scene-hotel','scene-chain','qc-assembly','qc-inspection','qc-packing'];
export const requiredIds = [...contextIds, ...skus.flatMap(sku => ['front','angle','detail'].map(slot => `${sku}-${slot}`))];
const sha256 = data => createHash('sha256').update(data).digest('hex');
const check = (t, message) => { if (!t) throw new Error(message); };
const integerPair = (w,h) => Number.isSafeInteger(w) && Number.isSafeInteger(h) && w>0 && h>0;
const isSha = s => typeof s === 'string' && /^[a-f\d]{64}$/.test(s);
const format = n => Number(n).toLocaleString('en');
const text = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);

// A deliberately mild shared grade: warm highlights, neutral mids and reduced
// saturation. Strength here is brightness compensation, not a content edit.
export async function preparePhoto(original, edit) {
  const p = presets[edit.preset];
  check(p, `Unknown preset: ${edit.preset}`);
  const oriented = await sharp(original,inputOptions).autoOrient().toColourspace('srgb').removeAlpha().raw().toBuffer({resolveWithObject:true});
  const src = { raw: oriented.info, ...inputOptions };
  const sw = oriented.info.width, sh = oriented.info.height;
  const [rw,rh] = p.ratio;
  const [x,y,zoom=1] = edit.framing;
  check(x>=0 && x<=1 && y>=0 && y<=1 && zoom>=1 && zoom<=2.5, 'Invalid crop');
  const scale = Math.floor(Math.min(sw/rw,sh/rh)/zoom);
  const w = rw*scale, h = rh*scale;
  const box = { left: Math.round((sw-w)*x), top: Math.round((sh-h)*y), width:w, height:h };
  const patches = [];
  for (const mask of edit.masks ?? []) {
    const [mx,my,mw,mh] = mask;
    check(mx>=0 && my>=0 && mw>0 && mh>0 && mx+mw<=1 && my+mh<=1 && mw*mh<0.04,'Unbounded sign mask');
    const left=Math.round(mx*w), top=Math.round(my*h), width=Math.round(mw*w), height=Math.round(mh*h);
    const region={left:box.left+left,top:box.top+top,width,height};
    const tiny=Math.max(1,Math.floor(width/80));
    const patch=await sharp(oriented.data,src).extract(region).resize(tiny, null).raw().toBuffer({resolveWithObject:true});
    const enlarged=await sharp(patch.data,{raw:patch.info}).resize(width,height,{fit:'fill'}).blur(Math.max(1,Math.ceil(width/56))).png().toBuffer();
    patches.push({input:enlarged,left,top});
  }
  let cropped=await sharp(oriented.data,src).extract(box).raw().toBuffer({resolveWithObject:true});
  if (patches.length) cropped=await sharp(cropped.data,{raw:cropped.info}).composite(patches).raw().toBuffer({resolveWithObject:true});
  const ow = Math.min(p.width,w), oh = Math.round(ow*rh/rw);
  check(ow>=p.minWidth && oh>=p.minHeight, `Crop is below the ${p.minWidth}×${p.minHeight} floor (${ow}×${oh})`);
  for (let quality=p.quality; quality>=69; quality-=4) {
    const product = await sharp(cropped.data,{raw:cropped.info})
      .resize(ow,oh,{fit:'fill',kernel:'lanczos3',withoutEnlargement:true})
      .modulate({ brightness:edit.brightness ?? 1.015, saturation:edit.saturation ?? 0.82 })
      .linear([1.024,1.00,0.962],[0,0,1.0])
      .sharpen({sigma:0.46,m1:0.7,m2:1.0})
      .webp({quality,effort:6,smartSubsample:true}).toBuffer({resolveWithObject:true});
    if (product.info.size <= p.maxBytes) return {data:product.data,width:product.info.width,height:product.info.height,quality};
  }
  throw new Error(`Photo cannot meet the ${p.maxBytes}-byte budget at approved quality`);
}

const hex = bits => BigInt(`0b${bits.map(Number).join('')}`).toString(16).padStart(16,'0');
const distance = (a,b) => {
  let n=BigInt(`0x${a}`)^BigInt(`0x${b}`), d=0;
  while (n) { n&=n-1n; d++; }
  return d;
};
export async function visualHashes(image) {
  const gray = (w,h) => sharp(image,inputOptions).autoOrient().grayscale().resize(w,h,{fit:'fill'}).raw().toBuffer();
  const [edge,luma] = await Promise.all([gray(9,8),gray(32,32)]);
  const dHash=hex(Array.from({length:64},(_,i)=>edge[i+Math.floor(i/8)] > edge[i+Math.floor(i/8)+1]));
  const basis=Array.from({length:8},(_,v)=>Array.from({length:32},(_,k)=>Math.cos(Math.PI*(2*k+1)*v/64)));
  const coeffs=[];
  for (const by of basis) for (const bx of basis) {
    let value=0;
    for(let y=0;y<32;y++) for(let x=0;x<32;x++) value+=luma[y*32+x]*bx[x]*by[y];
    coeffs.push(value);
  }
  const median=coeffs.slice(1).sort((a,b)=>a-b)[31];
  return { dHash, pHash:hex(coeffs.map((v,i)=>i!==0&&v>median)) };
}

function requireSource(item) {
  const {id,source,license}=item;
  const page = new URL(source.page);
  const file = new URL(source.downloadUrl);
  const cc = new URL(license.url);
  check([page,file,cc].every(u=>u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&!u.search),`${id}: non-canonical URL`);
  const wp=source.provider==='WordPress Photo Directory' && page.hostname==='wordpress.org' && /^\/photos\/photo\/[a-z0-9]+\/$/.test(page.pathname) && file.hostname==='pd.w.org';
  const commons=source.provider==='Wikimedia Commons' && page.hostname==='commons.wikimedia.org' && page.pathname.startsWith('/wiki/File:') && (
    file.hostname==='upload.wikimedia.org' && file.pathname.startsWith('/wikipedia/commons/') ||
    source.variant==='provider-resized' && file.hostname==='thumb.wikimedia.org' && file.pathname.startsWith('/wikipedia/commons/thumb/')
  );
  if (source.variant==='provider-resized') {
    const original = new URL(source.originalUrl);
    check(original.protocol==='https:'&&!original.username&&!original.password&&!original.port&&!original.hash&&!original.search&&original.hostname===(wp?'pd.w.org':'upload.wikimedia.org'),`${id}: missing canonical original`);
  }
  check(wp||commons,`${id}: invalid provider/file pair`);
  const by=license.name.match(/^CC BY ([1-4]\.[05])$/);
  const isCc0=license.name==='CC0 1.0' && cc.href==='https://creativecommons.org/publicdomain/zero/1.0/';
  const isBy=by && cc.href===`https://creativecommons.org/licenses/by/${by[1]}/`;
  const isPd=commons && license.name==='Public domain' && cc.href===page.href;
  check((isCc0||isBy||isPd) && (!wp||isCc0) && license.attributionRequired===Boolean(isBy),`${id}: unsupported or mismatched license`);
  check(source.title?.trim() && source.photographer?.trim() && isSha(source.sha256),`${id}: missing source audit fields`);
  check(integerPair(source.width,source.height) && Number.isSafeInteger(source.bytes) && source.bytes>0,`${id}: missing source geometry`);
}

export async function verifyPack(manifest, directory=root, originals) {
  const m = manifest;
  check(m.schemaVersion===1 && m.notice?.en?.trim() && m.notice?.zh?.trim(),'Unexpected media manifest schema');
  check(m.items?.length===requiredIds.length,'Expected exactly 28 assigned media slots');
  const list = (await readdir(directory)).filter(p=>p.endsWith('.webp')).sort();
  check(JSON.stringify([...requiredIds].map(id=>`${id}.webp`).sort())===JSON.stringify(list),'Unexpected/missing WebP files');
  const sets={output:new Set(),source:new Set(),pages:new Set(),downloads:new Set()};
  const unique=(type,value,id)=>{check(!sets[type].has(value),`${id}: duplicate ${type}`); sets[type].add(value);};
  const hashes=[];
  const sourceHashes=[];
  const types={};
  let total=0;
  for (const [i,item] of m.items.entries()) {
    const {id,file,source,license,alt,width,height,processing,modifications}=item;
    check(id===requiredIds[i] && file===`${id}.webp` && item.kind==='photograph' && item.illustrative===true, `${id}: invalid slot or classification`);
    check(alt?.zh?.trim() && alt?.en?.trim() && item.use?.zh?.trim() && item.use?.en?.trim() && modifications?.zh?.trim() && modifications?.en?.trim(),`${id}: bilingual data missing`);
    check(!/\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|certified|verona)\b/i.test(alt.en),`${id}: alt text must not make product claims`);
    requireSource(item);
    const profile=presets[processing.preset];
    check(profile && integerPair(width,height) && width >= profile.minWidth && height >= profile.minHeight && width<=profile.width && Math.abs(width*profile.ratio[1]/profile.ratio[0]-height)<=0.5,`${id}: dimensions out of profile`);
    unique('pages',source.page,id);
    unique('downloads',source.downloadUrl,id);
    unique('source',source.sha256,id);
    const output = await readFile(join(directory,file));
    const md = await sharp(output,inputOptions).metadata();
    check(md.format==='webp' && md.width===width && md.height===height && !md.hasAlpha && !md.exif,`${id}: actual WebP not equal to manifest, or EXIF was not stripped`);
    check(sha256(output)===item.sha256 && output.length===item.bytes && output.length<=profile.maxBytes,`${id}: invalid digest or size`);
    unique('output',item.sha256,id);
    const visual = await visualHashes(output);
    check(visual.pHash===item.visualHashes?.pHash && visual.dHash===item.visualHashes?.dHash,`${id}: invalid visual fingerprints`);
    hashes.push({id,...visual});
    if (originals) {
      const raw=await readFile(join(originals,`${id}.source`));
      const rawMd=await sharp(raw,inputOptions).metadata();
      check(sha256(raw)===source.sha256 && raw.length===source.bytes && rawMd.width===source.width && rawMd.height===source.height,`${id}: original byte digest/dimensions do not match`);
      sourceHashes.push({id,...await visualHashes(raw)});
    }
    total+=output.length;
    types[license.name]=(types[license.name]??0)+1;
  }
  const pairs = (items,name) => items.flatMap((a,i)=>items.slice(i+1).map(b=>({a:a.id,b:b.id,d:distance(a.dHash,b.dHash),p:distance(a.pHash,b.pHash),kind:name})));
  const comparisons=[...pairs(hashes,'output'),...pairs(sourceHashes,'source')];
  const suspicious=comparisons.filter(v=>(v.d<=7&&v.p<=12)||(v.p<=7&&v.d<=14));
  check(!suspicious.length,`Likely repeated compositions: ${JSON.stringify(suspicious)}`);
  return { items:m.items.length, bytes:total, licenses:types, uniqueSources:sets.source.size, uniqueWebP:sets.output.size,
    sourceBytesChecked:Boolean(originals), comparedPhotographPairs:comparisons.length,
    closest:comparisons.sort((a,b)=>a.p+a.d-b.p-b.d).slice(0,4) };
}

export async function writeReview(m, directory=root) {
  // Keep sheets, local HTML and its image copies out of the packaged demo inputs.
  await mkdir(reviewRoot, { recursive: true });
  await Promise.all(m.items.map(item =>
    copyFile(join(directory, item.file), join(reviewRoot, item.file)),
  ));
  const two=[['context',m.items.slice(0,7)],['sku',m.items.slice(7)]];
  for (const [name,items] of two) {
    const w=296,h=225,n=4;
    const tiles=[];
    for (const [i,item] of items.entries()) {
      const x=i%n*w, y=Math.floor(i/n)*h;
      tiles.push({ input:await sharp(join(reviewRoot,item.file)).resize(w-14,h-42,{fit:'cover',position:'centre'}).jpeg({quality:86}).toBuffer(),left:x+7,top:y+7 });
      const label = `<svg width="${w-14}" height="32"><text x="0" y="13" fill="#ffe5c4" font-family="Arial" font-size="13" font-weight="bold">${text(item.id)}</text><text x="0" y="28" fill="#ccc6bd" font-family="Arial" font-size="11">${text(item.source.photographer.slice(0,31))} · ${text(item.license.name)}</text></svg>`;
      tiles.push({input:Buffer.from(label), left:x+7, top:y+h-33});
    }
    await sharp({create:{width:w*n,height:h*Math.ceil(items.length/n),channels:3,background:'#171614'}}).composite(tiles).jpeg({quality:88}).toFile(join(reviewRoot,`review-${name}.jpg`));
  }
  const html=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Verona / Photograph review and credits</title><style>
*{box-sizing:border-box}body{margin:0;background:#191815;color:#f6ecdf;font:16px/1.5 system-ui,sans-serif}main{padding:clamp(1rem,4vw,4rem);max-width:1440px;margin:auto}a{color:#ffd0a2}h1{font:600 clamp(2rem,4vw,4rem)/1 Georgia,serif}h2{margin-top:2.5rem}section>div{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:1.1rem}article{border:1px solid #51463a;background:#23211d;min-width:0}article img{display:block;width:100%;height:auto}article div{padding:1rem}h3,p{margin:0 0 .7rem}small{color:#d5c8b9;overflow-wrap:anywhere}a:focus-visible{outline:2px solid #fff;outline-offset:2px}strong{color:#ffd0a2}
</style></head><body><main><h1>Verona / Photograph review and credits</h1><p>${text(m.notice.en)}</p><p lang="zh">${text(m.notice.zh)}</p><p>All previews below load locally; the original and licence links navigate away only when selected.</p>
${two.map(([name,items])=>`<section><h2>${name==='context'?'Hero, settings and workshop':'Catalog references'}</h2><div>${items.map(item=>`<article id="${text(item.id)}"><a href="${text(item.file)}"><img src="${text(item.file)}" alt="${text(item.alt.en)}" width="${item.width}" height="${item.height}" loading="lazy"></a><div><h3>${text(item.id)}</h3><p>${text(item.alt.en)}<br><span lang="zh">${text(item.alt.zh)}</span></p><p><strong>${text(item.source.photographer)}</strong> · <a href="${text(item.source.page)}">${text(item.source.title)}</a> · <a href="${text(item.license.url)}">${text(item.license.name)}</a></p><small>${item.width} × ${item.height} · ${format(item.bytes)} B<br>${text(item.modifications.en)}</small></div></article>`).join('')}</div></section>`).join('\n')}
</main></body></html>\n`;
  await writeFile(join(reviewRoot,'review.html'),html);
}

async function main() {
  const [action='--verify',originalsFlag,originalsPath,...extra]=process.argv.slice(2);
  check(!extra.length && (!originalsFlag || originalsFlag==='--originals' && originalsPath) && ['--verify','--review','--rebuild'].includes(action),'Usage: node scripts/ops/s38-media.mjs [--verify|--review|--rebuild] [--originals PATH]');
  const originals=originalsPath?resolve(originalsPath):undefined;
  const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  if(action==='--rebuild') {
    check(originals, 'Rebuild requires --originals PATH, populated as <id>.source using the exact pinned source downloads');
    const rebuilt=[];
    check(JSON.stringify(manifest.items.map(v=>v.id))===JSON.stringify(requiredIds),'Invalid manifest slots');
    for (const item of manifest.items) {
      requireSource(item);
      const raw=await readFile(join(originals,`${item.id}.source`));
      check(sha256(raw)===item.source.sha256,`${item.id}: source checksum mismatch`);
      const output=await preparePhoto(raw,item.processing);
      check(sha256(output.data)===item.sha256,`${item.id}: non-reproducible result (use project-pinned Sharp/libwebp)`);
      rebuilt.push([join(root,item.file),output.data]);
    }
    await mkdir(root,{recursive:true});
    for(const [name,data] of rebuilt) await writeFile(name,data);
  }
  console.log(JSON.stringify(await verifyPack(manifest,root,originals),null,2));
  if(action!=='--verify') await writeReview(manifest);
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) await main();
