const MAP={1:()=>import("./ex1-36fd28f2.js"),2:()=>import("./ex2-a3deed67.js"),3:()=>import("./ex3-74ffa40c.js")};
const K="التجويد بيتاخد بالتلقي على شيخ. الشرح هنا للتقريب والمتابعة، ومش بديل عن التلقي والمشافهة.";
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const num=n=>String(n).replace(/\d/g,d=>"٠١٢٣٤٥٦٧٨٩"[d]);
const ld=(k,d)=>{try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch{return d}};
const sv=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const shuf=a=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const el=h=>{const t=document.createElement("template");t.innerHTML=h.trim();return t.content.firstElementChild};
const CSS=".ex-o{display:block;width:100%;text-align:right;padding:12px 14px;margin-top:8px;border-radius:14px;background:var(--card);color:var(--ink);border:1px solid var(--line);font:inherit;font-size:15px;line-height:1.7}.ex-o.ok{border-color:var(--accent);background:var(--accent-soft)}.ex-o.no{border-color:var(--danger);background:var(--danger-soft)}.ex-q{font-size:17px;line-height:1.9;font-weight:600;margin:6px 0}.ex-n{font-size:13px;color:var(--ink-faint)}.ex-score{font-size:34px;font-weight:700;text-align:center;margin:8px 0;color:var(--accent)}.ex-bar{height:6px;border-radius:3px;background:var(--line);margin:8px 0;overflow:hidden}.ex-bar i{display:block;height:100%;background:var(--accent)}.ex-miss{border-top:1px solid var(--line);padding-top:10px;margin-top:10px;line-height:1.8}.ex-miss a{color:var(--accent);font-weight:600}";
function pick(B,id,seen,miss){
  const by={};B.q.forEach((q,i)=>{(by[q.l]=by[q.l]||[]).push(i)});
  const ls=Object.keys(by),want=Math.min(B.n,B.q.length),out=[],used=new Set();
  const sset=new Set(seen);
  let guard=0;
  while(out.length<want&&guard++<500){
    const pool=[];ls.forEach(l=>{const left=by[l].filter(i=>!used.has(i));if(left.length){const w=1+(miss[l]||0)-(out.filter(i=>B.q[i].l==l).length>1?1:0);for(let k=0;k<Math.max(1,w);k++)pool.push(l)}});
    if(!pool.length)break;
    // prefer lessons with fewer picks so far, then weight by past misses
    const cnt=l=>out.filter(i=>B.q[i].l==l).length;
    const minc=Math.min(...pool.map(cnt));
    const cand=pool.filter(l=>cnt(l)<=minc);
    const l=cand[Math.floor(Math.random()*cand.length)];
    const left=by[l].filter(i=>!used.has(i));
    const fresh=left.filter(i=>!sset.has(i));
    const src=fresh.length?fresh:left;
    const i=src[Math.floor(Math.random()*src.length)];
    used.add(i);out.push(i);
  }
  return shuf(out);
}
export async function renderExam(root,id){
  const load=MAP[id];
  root.innerHTML="";
  const wrap=el('<div class="lesson"></div>');
  root.appendChild(wrap);
  if(!load){wrap.appendChild(el('<div class="card"><p class="muted">الامتحان ده لسه متجهزش.</p></div>'));return{title:"امتحان",back:"#/lessons"}}
  let B;
  try{B=(await load()).BANK}catch{wrap.appendChild(el('<div class="card"><p class="muted">مقدرتش أحمّل الامتحان. افتحه مرة وأنت متصل بالإنترنت.</p></div>'));return{title:"امتحان",back:"#/lessons"}}
  if(!document.getElementById("ex-css")){const s=document.createElement("style");s.id="ex-css";s.textContent=CSS;document.head.appendChild(s)}
  const key="exam"+id,st=ld(key,{best:null,seen:[],miss:{},tries:0});
  const notice=()=>el('<div class="card"><p class="muted">'+esc(K)+'</p></div>');
  function start(){
    st.tries=(st.tries||0)+1;
    const idx=pick(B,id,st.seen||[],st.miss||{});
    const ans=[];let cur=0;
    wrap.innerHTML="";
    function show(){
      wrap.innerHTML="";wrap.appendChild(notice());
      const qi=idx[cur],q=B.q[qi];
      const card=el('<div class="card"></div>');
      card.appendChild(el('<p class="ex-n">سؤال '+num(cur+1)+' من '+num(idx.length)+'</p>'));
      card.appendChild(el('<div class="ex-bar"><i style="width:'+Math.round(cur/idx.length*100)+'%"></i></div>'));
      card.appendChild(el('<p class="ex-q">'+esc(q.q)+'</p>'));
      const opts=shuf(q.o.map((t,i)=>({t,ok:i===0})));
      const box=el('<div></div>');let done=false;
      opts.forEach(o=>{
        const b=el('<button type="button" class="ex-o">'+esc(o.t)+'</button>');
        b.addEventListener("click",()=>{
          if(done)return;done=true;
          [...box.children].forEach((c,i)=>{if(opts[i].ok)c.classList.add("ok")});
          if(!o.ok)b.classList.add("no");
          ans.push({qi,ok:o.ok,pick:o.t});
          card.appendChild(el('<p class="muted" style="margin-top:12px">'+(o.ok?"صح. ":"غلط. ")+esc(q.e)+'</p>'));
          const nx=el('<button type="button" class="btn"></button>');
          nx.textContent=cur+1<idx.length?"التالي":"شوف النتيجة";
          nx.addEventListener("click",()=>{cur++;cur<idx.length?show():end()});
          card.appendChild(nx);
        });
        box.appendChild(b);
      });
      card.appendChild(box);wrap.appendChild(card);
      wrap.appendChild(notice());
      window.scrollTo(0,0);
    }
    function end(){
      const right=ans.filter(a=>a.ok).length,total=ans.length,pct=Math.round(right/total*100);
      st.seen=[...new Set([...(st.seen||[]),...idx])];
      if(st.seen.length>=B.q.length)st.seen=[];
      st.miss=st.miss||{};
      ans.forEach(a=>{const l=B.q[a.qi].l;if(!a.ok)st.miss[l]=Math.min(3,(st.miss[l]||0)+1);else if(st.miss[l])st.miss[l]--});
      const prev=st.best;
      if(prev==null||right>prev)st.best=right;
      sv(key,st);
      wrap.innerHTML="";wrap.appendChild(notice());
      const pass=right>=B.pass;
      const c=el('<div class="card"></div>');
      c.appendChild(el('<h2 class="ls-title">'+esc(B.title)+'</h2>'));
      c.appendChild(el('<div class="ex-score">'+num(right)+' / '+num(total)+'</div>'));
      c.appendChild(el('<p class="muted" style="text-align:center">'+(pass?"عدّيت الامتحان. ":"لسه ما عدّيتش. ")+"النجاح: "+num(B.pass)+" صح من "+num(B.n)+" على الأقل. "+"أفضل نتيجة ليك: "+num(st.best)+" من "+num(total)+".</p>"));
      const miss=ans.filter(a=>!a.ok);
      if(miss.length){
        c.appendChild(el('<p class="ls-h" style="margin-top:14px">الأسئلة اللي غلطت فيها</p>'));
        miss.forEach(a=>{const q=B.q[a.qi];
          c.appendChild(el('<div class="ex-miss"><div>'+esc(q.q)+'</div><div class="muted">اخترت: '+esc(a.pick)+' | الصح: '+esc(q.o[0])+'</div><div class="muted">'+esc(q.e)+'</div><a href="#/lesson/'+q.l+'">راجع الدرس: '+esc(B.lessons[q.l]||"")+'</a></div>')) });
      }else c.appendChild(el('<p class="muted" style="text-align:center">كل الإجابات صح.</p>'));
      const r=el('<button type="button" class="btn">إعادة الامتحان بأسئلة جديدة</button>');
      r.addEventListener("click",start);c.appendChild(r);
      c.appendChild(el('<a class="btn ghost" style="margin-top:8px" href="#/lessons">رجوع للدروس</a>'));
      wrap.appendChild(c);wrap.appendChild(notice());window.scrollTo(0,0);
    }
    show();
  }
  const intro=el('<div class="card"></div>');
  intro.appendChild(el('<h2 class="ls-title">'+esc(B.title)+'</h2>'));
  intro.appendChild(el('<p class="muted">'+num(B.n)+' سؤال بتتختار عشوائي من دروس المستوى، وبعد كل إجابة بتشوف الصح والتفسير. الأسئلة والاختيارات بتتغير في كل مرة. النجاح: '+num(B.pass)+' صح من '+num(B.n)+' على الأقل. النتيجة محفوظة على جهازك بس.</p>'));
  if(st.best!=null)intro.appendChild(el('<p class="muted">أفضل نتيجة ليك: '+num(st.best)+' من '+num(B.n)+' في '+num(st.tries||0)+' محاولة.</p>'));
  const go=el('<button type="button" class="btn">ابدأ الامتحان</button>');go.addEventListener("click",start);intro.appendChild(go);
  wrap.appendChild(notice());wrap.appendChild(intro);wrap.appendChild(notice());
  return{title:"امتحان المستوى",sub:B.title,back:"#/lessons"};
}
