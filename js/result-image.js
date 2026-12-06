import {COLORS} from './engine.js';

const actions = document.getElementById('result-image-actions');
const save = document.getElementById('result-image-download');
const intent = document.getElementById('result-image-intent');
const status = document.getElementById('result-image-status');
const labels = {
 ja:['結果画像と投稿','結果画像を保存','Xの投稿画面を開く','画像を準備中です。','画像を保存し、投稿画面で添付してください。','画像を作れませんでした。本文とURLは共有できます。'],
 en:['Result image and post','Save result image','Open X composer','Preparing the image.','Save the image, then attach it to the post.','Could not make the image. You can still share the text and link.'],
 de:['Ergebnisbild und Beitrag','Bild speichern','X-Beitrag öffnen','Das Bild wird erstellt.','Bild speichern und anhängen.','Bild nicht verfügbar. Text und Link bleiben teilbar.'],
 es:['Imagen y publicación','Guardar imagen','Abrir publicación en X','Preparando la imagen.','Guarda la imagen y adjúntala al publicar.','Imagen no disponible. Puedes compartir el texto y el enlace.'],
 fr:['Image et publication','Enregistrer l’image','Ouvrir la publication sur X','Préparation de l’image.','Enregistrez l’image puis joignez-la.','Image indisponible. Le texte et le lien restent partageables.'],
 id:['Gambar dan kiriman','Simpan gambar','Buka kiriman X','Menyiapkan gambar.','Simpan gambar lalu lampirkan.','Gambar tidak tersedia. Teks dan tautan tetap bisa dibagikan.'],
 it:['Immagine e post','Salva immagine','Apri la pubblicazione su X','Preparazione dell’immagine.','Salva l’immagine e allegala al post.','Immagine non disponibile. Puoi condividere testo e link.'],
 ko:['결과 이미지 및 게시','결과 이미지 저장','X 게시 화면 열기','이미지 준비 중입니다.','이미지를 저장한 뒤 게시물에 첨부하세요.','이미지를 만들지 못했습니다. 텍스트와 링크는 공유할 수 있습니다.'],
 'pt-BR':['Imagem e publicação','Salvar imagem','Abrir publicação no X','Preparando a imagem.','Salve a imagem e anexe-a à publicação.','Imagem indisponível. Ainda é possível compartilhar texto e link.'],
 ru:['Изображение и публикация','Сохранить изображение','Открыть редактор X','Изображение готовится.','Сохраните изображение и прикрепите к записи.','Изображение недоступно. Можно поделиться текстом и ссылкой.'],
 th:['ภาพผลลัพธ์และโพสต์','บันทึกภาพผลลัพธ์','เปิดหน้าโพสต์ X','กำลังเตรียมภาพ','บันทึกภาพแล้วแนบในโพสต์','สร้างภาพไม่ได้ แต่ยังแชร์ข้อความและลิงก์ได้'],
 tr:['Sonuç görseli ve gönderi','Görseli kaydet','X gönderi ekranını aç','Sonuç görseli hazırlanıyor.','Görseli kaydedip gönderiye ekle.','Görsel hazırlanamadı. Metin ve bağlantı paylaşılabilir.'],
 vi:['Ảnh kết quả và bài đăng','Lưu ảnh kết quả','Mở trình soạn X','Đang chuẩn bị ảnh.','Lưu ảnh rồi đính kèm vào bài đăng.','Không tạo được ảnh. Vẫn có thể chia sẻ văn bản và liên kết.'],
 'zh-Hans':['结果图片和发帖','保存结果图片','打开 X 发帖页面','正在准备结果图片。','请保存图片，然后在帖子中添加附件。','无法生成图片，仍可分享文字和链接。'],
 'zh-Hant':['結果圖片與發文','儲存結果圖片','開啟 X 發文頁面','正在準備結果圖片。','請儲存圖片，再將它附加到貼文。','無法產生圖片，仍可分享文字和連結。'],
};
let revision = 0, resultFile = null, blobUrl = null, nativeBusy = false, failed = false;
export function clearResultImage() {
  revision++;
  nativeBusy=false;
  failed=false;
  resultFile=null;
  if(blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl=null;
  actions.hidden=true;
  actions.open=false;
  save.hidden=true;
  save.removeAttribute('href');
  intent.removeAttribute('href');
  status.textContent='';
}
function paint(data) {
  const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Image canvas unavailable');
  const rows=[], separators=[];
  const palette=COLORS.map(color=>color.hex);
  let y=110;
  const font=(size,weight)=>weight+' '+size+'px system-ui, -apple-system, "Noto Sans CJK JP", sans-serif';
  const segment=typeof Intl.Segmenter==='function'?new Intl.Segmenter(data.language,{granularity:'grapheme'}):null;
  const words=typeof Intl.Segmenter==='function'?new Intl.Segmenter(data.language,{granularity:'word'}):null;
  const graphemes=text=>segment?[...segment.segment(text)].map(v=>v.segment):Array.from(text);
  const add=(value,size,weight,ink,x=103,limit=714,align='left')=>{
    if(!value) return;
    ctx.font=font(size,weight);
    let s='';
    const push=chunk=>{rows.push({chunk,size,weight,ink,x,y,align});y+=Math.ceil(size*1.45);};
    const phrases=words?[...words.segment(value)].map(v=>v.segment):value.split(/(\s+)/u);
    const chunks=phrases.flatMap(part=>ctx.measureText(part).width>limit?graphemes(part):[part]);
    for(const g of chunks){
      if(!s&&!g.trim())continue;
      if(s&&ctx.measureText(s+g).width>limit){
        if(s.trimEnd())push(s.trimEnd());
        s=g.trimStart();
      }else s+=g;
    }
    if(s.trimEnd())push(s.trimEnd());
  };
  add(data.title,63,900,'#182337',103,500); 
  add(data.outcome,37,850,'#4d2770',103,500);
  y=Math.max(y+30,300);
  const focusTop=y-16;
  const focus=data.metrics.at(-1);
  if(focus){
    add(focus.label,30,800,'#4d2770',460,654,'center');
    add(focus.value,76,900,'#182337',460,654,'center');
  }
  const focusBottom=y+13;
  y+=46;
  for(const r of data.metrics.slice(0,-1)){
    const top=y;
    add(r.label,32,700,'#475569',124,332);
    const leftEnd=y;
    y=top;
    add(r.value,34,800,'#182337',500,307);
    y=Math.max(leftEnd,y)+14;
    separators.push({top,bottom:y});
    y+=16;
  }
  const noteTop=y+6;
  if(data.best){y+=22;add(data.best,28,680,'#4d2770',125,670);y+=10;}
  canvas.width=920;canvas.height=y+76;
  const box=(x,y,w,h,r,fill)=>{
    ctx.fillStyle=fill;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();
  };
  const ribbon=ctx.createLinearGradient(0,0,920,canvas.height);
  [palette[0],palette[3],palette[1],palette[4],palette[5]].forEach((c,i)=>ribbon.addColorStop(i/4,c));
  ctx.fillStyle=ribbon;ctx.fillRect(0,0,920,canvas.height);
  box(24,24,872,canvas.height-48,38,'#ffffffdf');
  box(47,46,826,canvas.height-92,29,'#fff');
  palette.forEach((color,i)=>{
    box(103+i*90,67,74,10,5,color);
    const x=652+(i%4)*40,y=117+Math.floor(i/4)*45;
    box(x,y+4,32,32,9,'#17233b19');
    box(x,y,32,32,9,color);
  });
  const focusGradient=ctx.createLinearGradient(103,focusTop,817,focusBottom);
  focusGradient.addColorStop(0,palette[3]+'50');
  focusGradient.addColorStop(.49,palette[5]+'3b');
  focusGradient.addColorStop(1,palette[1]+'37');
  box(103,focusTop,714,focusBottom-focusTop,23,focusGradient);
  [palette[3],palette[5],palette[1]].forEach((c,i)=>box(398+i*43,focusBottom-11,35,4,2,c));
  separators.forEach(({top,bottom},i)=>{
    const color=[palette[1],palette[7],palette[0]][i]??palette[4];
    box(103,top-7,714,bottom-top+4,13,color+'0f');
    box(103,top+2,7,Math.min(33,bottom-top-8),3,color);
  });
  if(data.best){
    box(103,noteTop,714,y-noteTop+8,15,palette[4]+'13');
    box(103,noteTop+14,7,31,3,palette[4]);
  }
  ctx.textBaseline='top';
  for(const b of rows){
    ctx.font=font(b.size,b.weight);ctx.fillStyle=b.ink;ctx.textAlign=b.align;
    ctx.fillText(b.chunk,b.x,b.y);
  }
  return canvas;
}
export function prepareResultImage(data) {
  clearResultImage();
  const id=revision;
  const words=labels[data.language]??labels.en;
  actions.querySelector('summary').textContent=words[0];
  save.textContent=words[1];intent.textContent=words[2];status.textContent=words[3];
  intent.href=data.intentUrl;
  actions.hidden=false;
  const fail=()=>{if(id===revision){failed=true;status.textContent=words[5];}};
  const generate=()=>{
    if(id!==revision)return;
    try {paint(data).toBlob(blob=>{
      if(id!==revision)return;
      if(!blob){fail();return;}
      try{
        resultFile=typeof File==='function'?new File([blob],'iroate-result.png',{type:'image/png'}):null;
        blobUrl=URL.createObjectURL(blob);
        save.href=blobUrl;save.hidden=false;status.textContent=words[4];
      }catch{fail();}
    },'image/png');}catch{fail();}
  };
  if(document.fonts?.status==='loading')document.fonts.ready.then(generate,generate);
  else generate();
}
export function activateResultImage({text,url,openText}) {
  if(nativeBusy)return;
  if(!blobUrl){
    actions.open=true;
    if(failed)openText();
    return;
  }
  const payload={files:[resultFile],text,url};
  let can=false;
  try{can=!!resultFile&&typeof navigator.share==='function'&&navigator.canShare?.({files:payload.files})===true&&navigator.canShare(payload)===true;}catch{}
  if(!can){actions.open=true;save.click();openText();return;}
  nativeBusy=true;
  const id=revision;
  const done=error=>{
    if(id!==revision)return;
    nativeBusy=false;
    if(error&&error.name!=='AbortError')actions.open=true;
  };
  try{Promise.resolve(navigator.share(payload)).then(()=>done(),done);}catch(error){done(error);}
}
