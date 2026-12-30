const models=[
 ["fin","FinBERT",9,"FinBERT missed 15 here. Across my three runs, it averaged 95.6% accuracy."],
 ["dis","DistilBERT",6,"DistilBERT was the fastest one I tried. It averaged 94.8% accuracy over three runs."],
 ["gpt","gpt-5.4-mini",700,"GPT missed eight sentences, the fewest here. The timer includes the trip to the API and back."],
 ["one","Qwen · one line",284,"I started with a one-line prompt. Qwen missed 47 of the 208 neutral sentences."],
 ["tun","Qwen · tuned",560,"I got the score up, but my code had to ask Qwen twice on 274 sentences."],
 ["jsn","Qwen · JSON",254,"I asked for JSON the first time. The median dropped by 306 ms. I got one fewer right."]
];
function matrix(k){
 const [id,,ms,note]=models[k],record=P[id];
 const correct=record.right;
 return `<div class="readval"><strong>${correct} / 339</strong><span>${(100*correct/339).toFixed(1)}% · ${ms} ms</span></div>
 <div class="matrix" aria-hidden="true">${[...record.w].map(n=>`<i class="bit${n}"></i>`).join("")}</div>
 <div class="legend">■ correct　<span>■ miss</span>${record.w.includes("2")?"　<b>■ correct on retry</b>":""}</div>
 <p>${note}</p><div class="legend">${Object.entries(record.by).map(([name,pair])=>`${name} ${pair.join("/")}`).join(" · ")}</div>`;
}
const segment=(key,labels,selected)=>`<div class="seg" role="group" aria-label="${key}">${labels.map((s,i)=>`<button data-choice="${key}" value="${i}" aria-pressed="${i===selected}">${s}</button>`).join("")}</div>`;
function bar(label,number){return `<div class="barlabel">${label}<b>${number}%</b></div><div class="track"><i style="width:${number}%"></i></div>`}
const pc=n=>(Math.round(n*1000)/10).toFixed(1);
function calcFraud(t,m){
 const target=[90,95,99][t], [overall,fraud,review,empty,later]=C[target][m?"per":"one"];
 return bar("All payments",pc(overall))+bar("Fraud cases",pc(fraud))+bar("Fraud cases · next six months",pc(later))+`<p>${review?pc(review)+"% got both labels, so someone would have to review them.":pc(empty)+"% got neither label. Those all count as misses."} ${m?"Here I gave fraud its own cutoff.":"Here I used one cutoff for everything."}</p>`;
}

const byId=id=>document.getElementById(id);
const stateLab={model:0,target:1,threshold:0};
byId("lab-sentiment").innerHTML=`<div class="labtitle">Each square is one sentence. Times are medians.</div>${segment("model",models.map(m=>m[1]),0)}<div id="modelResults" aria-live="polite"></div>`;
byId("lab-fraud").innerHTML=`<div class="labtitle">How often was the right answer one of the options?</div>${segment("target",["90%","95%","99%"],1)}${segment("threshold",["Shared","Separate for fraud"],0)}<div id="fraudResults" aria-live="polite"></div>`;
function updateResults(){
 document.querySelectorAll(".experiment [data-choice]").forEach(b=>b.setAttribute("aria-pressed",stateLab[b.dataset.choice]===+b.value));
 byId("modelResults").innerHTML=matrix(stateLab.model);
 byId("fraudResults").innerHTML=calcFraud(stateLab.target,stateLab.threshold)
}
document.querySelectorAll(".experiment [data-choice]").forEach(b=>b.onclick=()=>{stateLab[b.dataset.choice]=+b.value;updateResults()});
window.experimentCommand=(cmd,arg,raw)=>{
 if(cmd==="model"){
 const i=models.findIndex(m=>m[0]===arg.toLowerCase());if(i<0)return;
 stateLab.model=i;updateResults();return "sentiment"
 }
 let t=["90","95","99"].indexOf(arg.replace("%","")),mode=raw.toLowerCase().split(/\s+/)[2];
 if(t===-1||mode&&!["shared","separate"].includes(mode))return;
 stateLab.target=t;stateLab.threshold=mode==="separate"?1:0;updateResults();return "fraud"
};
updateResults();
for(const [id,items] of [["profile",biography],["historyBio",background],["postBody",journal]]){
 for(const text of items){const p=document.createElement("p");p.textContent=text;byId(id).appendChild(p)}
}

