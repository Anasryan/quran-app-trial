/* امتحان التذييل — المستوى ٢ والمستوى ٣
   البنك في data/exam/level-2.json (١٧٠ سؤال) و level-3.json (٥٧ سؤال).
   كل محاولة: ١٢ سؤال موزّعة على أنواع المستوى، النجاح ٩ من ١٢. */
const num=n=>String(n).replace(/\d/g,d=>"٠١٢٣٤٥٦٧٨٩"[d]);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const el=h=>{const t=document.createElement("template");t.innerHTML=h.trim();return t.content.firstElementChild};
const ld=(k,d)=>{try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch{return d}};
const sv=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const shuf=a=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const CSS=".ex-o{display:block;width:100%;text-align:right;padding:12px 14px;margin-top:8px;border-radius:14px;background:var(--card);color:var(--ink);border:1px solid var(--line);font:inherit;font-size:15px;line-height:1.7}.ex-o.ok{border-color:var(--accent);background:var(--accent-soft)}.ex-o.no{border-color:var(--danger);background:var(--danger-soft)}.ex-q{font-size:17px;line-height:1.9;font-weight:600;margin:6px 0}.ex-n{font-size:13px;color:var(--ink-faint)}.ex-score{font-size:34px;font-weight:700;text-align:center;margin:8px 0;color:var(--accent)}.ex-bar{height:6px;border-radius:3px;background:var(--line);margin:8px 0;overflow:hidden}.ex-bar i{display:block;height:100%;background:var(--accent)}.ex-miss{border-top:1px solid var(--line);padding-top:10px;margin-top:10px;line-height:1.8}.ex-miss a{color:var(--accent);font-weight:600}.ex-src{font-size:13px;line-height:1.9;color:var(--ink-soft);border-right:3px solid var(--line);padding-right:8px;margin-top:6px}";
const LV={
 2:{file:"./data/exam/level-2.json",title:"امتحان التذييل — المستوى ٢",n:12,pass:9,
    about:"١٢ سؤال من ١٧٠، موزّعة على أنواع المستوى: الفرق بين خاتمتين، أكمل الختام، الختام بييجي بعد إيه، وعدد المواضع.",
    types:{farq:"فرق بين خاتمتين",ikmel:"أكمل الختام",siyaq:"الختام بعد إيه",adad:"عدد المواضع"}},
 3:{file:"./data/exam/level-3.json",title:"امتحان التذييل — المستوى ٣",n:12,pass:9,
    about:"١٢ سؤال من ٥٧: ليه الختام ده هنا، والإجابة بنصّها من كتب التذييل.",
    types:{why:"ليه الختام ده هنا"}}
};
function pick(B,n,seen){
  const by={};B.questions.forEach((q,i)=>{(by[q.type]=by[q.type]||[]).push(i)});
  const types=Object.keys(by).filter(t=>by[t].length);
  const out=[],used=new Set();
  const per=Math.floor(n/types.length);let extra=n-per*types.length;
  for(const t of types){
    const want=per+(extra>0?1:0);if(extra>0)extra--;
    const pool=by[t].filter(i=>!used.has(i));
    const fresh=pool.filter(i=>!seen.includes(B.questions[i].id));
    const src=fresh.length>=want?fresh:pool;
    for(const i of shuf(src).slice(0,want)){used.add(i);out.push(i)}
  }
  return shuf(out);
}
function hub(wrap){
  const c=el('<div class="card"></div>');
  c.appendChild(el('<h2 class="ls-title">امتحان التذييل</h2>'));
  c.appendChild(el('<p class="muted">الامتحان بيسألك عن خواتيم الآيات: الفرق بين خاتمتين، تكملة الختام، موضعه، وعدده. كل محاولة ١٢ سؤال، والنجاح ٩ من ١٢. النتيجة محفوظة على جهازك بس.</p>'));
  wrap.appendChild(c);
  for(const id of Object.keys(LV)){
    const L=LV[id],st=ld("tazy"+id,{best:null,tries:0});
    const lv=el('<div class="card"></div>');
    lv.appendChild(el('<div class="ls-h">'+esc(L.title)+'</div>'));
    lv.appendChild(el('<p class="muted">'+esc(L.about)+'</p>'));
    if(st.best!=null)lv.appendChild(el('<p class="muted">أفضل نتيجة: '+num(st.best)+' من '+num(L.n)+' في '+num(st.tries||0)+' محاولة.</p>'));
    const b=el('<button type="button" class="btn">ابدأ</button>');
    b.addEventListener("click",()=>{location.hash="#/tazy/"+id});
    lv.appendChild(b);wrap.appendChild(lv);
  }
  const back=el('<a class="btn ghost" href="#/tadabbur">رجوع للتدبر</a>');wrap.appendChild(back);
  return{title:"امتحان التذييل",sub:"المستويين ٢ و٣",back:"#/tadabbur"};
}
export async function renderTazy(root,id){
  root.innerHTML="";
  const wrap=el('<div class="lesson"></div>');root.appendChild(wrap);
  if(!document.getElementById("tazy-css")){const s=document.createElement("style");s.id="tazy-css";s.textContent=CSS;document.head.appendChild(s)}
  if(!id)return hub(wrap);
  const L=LV[+id];
  if(!L){wrap.appendChild(el('<div class="card"><p class="muted">المستوى ده مش موجود.</p></div>'));return{title:"امتحان التذييل",back:"#/tadabbur"}}
  let B=null;
  try{const r=await fetch(L.file);if(!r.ok)throw new Error("x");B=await r.json()}catch(e){}
  if(!B||!B.questions||!B.questions.length){
    wrap.appendChild(el('<div class="card"><p class="muted">مقدرتش أحمّل بنك الأسئلة. افتحه مرة وأنت متصل بالإنترنت.</p></div>'));
    return{title:"امتحان التذييل",back:"#/tadabbur"};
  }
  const key="tazy"+id,st=ld(key,{best:null,seen:[],tries:0});
  const total=B.questions.length;
  function start(){
    st.tries=(st.tries||0)+1;
    const idx=pick(B,L.n,st.seen||[]);
    const ans=[];let cur=0;
    function show(){
      wrap.innerHTML="";
      const qi=idx[cur],q=B.questions[qi];
      const card=el('<div class="card"></div>');
      card.appendChild(el('<p class="ex-n">سؤال '+num(cur+1)+' من '+num(idx.length)+' • '+esc(L.types[q.type]||"")+'</p>'));
      card.appendChild(el('<div class="ex-bar"><i style="width:'+Math.round(cur/idx.length*100)+'%"></i></div>'));
      card.appendChild(el('<p class="ex-q">'+esc(q.question)+'</p>'));
      const opts=shuf(q.options.map((t,i)=>({t,ok:i===q.correct})));
      const box=el('<div></div>');let done=false;
      opts.forEach(o=>{
        const b=el('<button type="button" class="ex-o">'+esc(o.t)+'</button>');
        b.addEventListener("click",()=>{
          if(done)return;done=true;
          [...box.children].forEach((c,i)=>{if(opts[i].ok)c.classList.add("ok")});
          if(!o.ok)b.classList.add("no");
          ans.push({qi,ok:o.ok,pick:o.t});
          const fb=el('<div></div>');
          fb.appendChild(el('<p class="muted" style="margin-top:12px">'+(o.ok?"صح. ":"غلط. ")+'الصح: '+esc(q.answer||q.options[q.correct])+'</p>'));
          if(q.source)fb.appendChild(el('<div class="ex-src">'+esc(q.source)+'</div>'));
          card.appendChild(fb);
          const nx=el('<button type="button" class="btn"></button>');
          nx.textContent=cur+1<idx.length?"التالي":"شوف النتيجة";
          nx.addEventListener("click",()=>{cur++;cur<idx.length?show():end()});
          card.appendChild(nx);
        });
        box.appendChild(b);
      });
      card.appendChild(box);wrap.appendChild(card);
      window.scrollTo(0,0);
    }
    function end(){
      const right=ans.filter(a=>a.ok).length,pct=Math.round(right/ans.length*100);
      st.seen=[...new Set([...(st.seen||[]),...idx.map(i=>B.questions[i].id)])];
      if(st.seen.length>=total)st.seen=[];
      if(st.best==null||right>st.best)st.best=right;
      sv(key,st);
      wrap.innerHTML="";
      const pass=right>=L.pass;
      const c=el('<div class="card"></div>');
      c.appendChild(el('<h2 class="ls-title">'+esc(L.title)+'</h2>'));
      c.appendChild(el('<div class="ex-score">'+num(right)+' / '+num(ans.length)+'</div>'));
      c.appendChild(el('<p class="muted" style="text-align:center">'+(pass?"عدّيت. ":"لسه ما عدّيتش. ")+"النجاح "+num(L.pass)+" من "+num(L.n)+". أفضل نتيجة ليك: "+num(st.best)+' من '+num(L.n)+'.</p>'));
      const miss=ans.filter(a=>!a.ok);
      if(miss.length){
        c.appendChild(el('<p class="ls-h" style="margin-top:14px">الأسئلة اللي غلطت فيها</p>'));
        miss.forEach(a=>{
          const q=B.questions[a.qi];
          const d=el('<div class="ex-miss"></div>');
          d.appendChild(el('<div>'+esc(q.question)+'</div>'));
          d.appendChild(el('<div class="muted">اخترت: '+esc(a.pick)+' | الصح: '+esc(q.answer||q.options[q.correct])+'</div>'));
          if(q.source)d.appendChild(el('<div class="ex-src">'+esc(q.source)+'</div>'));
          d.appendChild(el('<a href="#/read/'+q.sura+'/'+q.aya+'">افتح الآية في المصحف</a>'));
          c.appendChild(d);
        });
      }else c.appendChild(el('<p class="muted" style="text-align:center">كل الإجابات صح.</p>'));
      const r=el('<button type="button" class="btn">إعادة الامتحان بأسئلة جديدة</button>');
      r.addEventListener("click",start);c.appendChild(r);
      c.appendChild(el('<a class="btn ghost" style="margin-top:8px" href="#/tazy">رجوع لامتحانات التذييل</a>'));
      wrap.appendChild(c);window.scrollTo(0,0);
    }
    show();
  }
  const intro=el('<div class="card"></div>');
  intro.appendChild(el('<h2 class="ls-title">'+esc(L.title)+'</h2>'));
  intro.appendChild(el('<p class="muted">'+esc(L.about)+'</p>'));
  intro.appendChild(el('<p class="muted">كل مرة بتتختار أسئلة جديدة، وبعد كل إجابة بتشوف الصح ومصدره. النجاح: '+num(L.pass)+' من '+num(L.n)+' على الأقل. النتيجة محفوظة على جهازك بس.</p>'));
  if(st.best!=null)intro.appendChild(el('<p class="muted">أفضل نتيجة ليك: '+num(st.best)+' من '+num(L.n)+' في '+num(st.tries||0)+' محاولة.</p>'));
  const go=el('<button type="button" class="btn">ابدأ الامتحان</button>');go.addEventListener("click",start);intro.appendChild(go);
  intro.appendChild(el('<a class="btn ghost" style="margin-top:8px" href="#/tazy">رجوع</a>'));
  wrap.appendChild(intro);
  return{title:L.title,sub:"١٢ سؤال",back:"#/tazy"};
}
