// Bolin's profile, directory contents and public links
const since=Date.now();
const biography=[
 "Hey, I’m Bolin. I live just outside Chicago. I was going to keep this website simple, but I also really wanted a terminal.",
 "I got back from Japan in October and I’m already checking flights again. I also run a fantasy basketball league. If I sent you a trade, hear me out."
];
const background=[
 "I start my master’s in computer science at UIUC in January 2027. I’m doing the Chicago program and plan to finish in May 2028.",
 "I did my undergrad at Illinois Tech. I made the Dean’s List and graduated in August 2026 with a B.S. in data science and a 3.68 GPA.",
 "First Response · May – Jul 2026. I co-led seven developers on this class project at Illinois Tech. We had to get readings from our sensors onto a website for first responders. I gave the weekly updates and drafted our technical paper.",
 "Roblox · May 2025 – Jul 2026. A friend and I made two games that have over 440,000 visits between them. I worked on saves, shops and leaderboards in Luau. In Sell Apple Juice, I also wrote the code that figures out how much money you made while you were offline."
];
const journal=[
 "I used GEPA to tune Qwen’s prompt and got the accuracy up from 79.4% to 91.2%. Then I looked at the time.",
 "560 ms for one sentence? I checked the requests. On 274 of the 339 sentences, DSPy couldn’t read the first reply. So it asked Qwen the same question again, this time asking for JSON. I’d timed both calls.",
 "At that point I figured I might as well ask for JSON the first time. The retries went away and the median dropped to 254 ms.",
 "I got 308 right instead of 309. So which sentence did I lose? Turns out Qwen fixed one mistake and made two new ones."
];
const contactMail="bolinzhu701@gmail.com";
const SITE_VIEWS={};
function page(key,place,url,title,folder,command){
 const section=folder||key;
 SITE_VIEWS[key]={url:"#"+url,path:"~"+url,node:place,mode:folder?"read":"map",section,cd:command||key,title:key==="home"?title:title+" · Bolin Zhu"};
}
page("home","hub","/","Bolin Zhu · ML and data engineering");
page("projects","projects","/projects","Projects");
page("sentiment","sentiment","/projects/sentiment","Financial sentiment","projects");
page("fraud","a","/projects/fraud","Fraud coverage","projects");
page("blog","blog","/blog","Field notes");
page("post001","001","/blog/001","The second request","blog","001");
page("about","about","/about","About");
const SITE_NODES={
 hub:{parent:null,label:"bolin@chi",path:"~/",view:"home"},
 about:{parent:"hub",label:"about/",kind:"dir",view:"about",path:"~/about"},
 whoami:{parent:"about",label:"whoami",kind:"leaf",view:"about",path:"~/about/whoami"},
 history:{parent:"about",label:"history",kind:"leaf",view:"about",path:"~/about/history"},
 blog:{parent:"hub",label:"blog/",kind:"dir",view:"blog",path:"~/blog"},
 "001":{parent:"blog",label:"001",kind:"leaf",view:"post001",path:"~/blog/001",type:"post"},
 projects:{parent:"hub",label:"projects/",kind:"dir",view:"projects",path:"~/projects"},
 sentiment:{parent:"projects",label:"NLP/",chip:"LIVE",kind:"leaf",icon:"srv",view:"sentiment",path:"~/projects/sentiment",type:"proj",note:"Model evaluation"},
 a:{parent:"projects",label:"Risk/",chip:"LIVE",kind:"leaf",icon:"srv",view:"fraud",path:"~/projects/fraud",type:"proj",note:"Fraud coverage"},
 s:{parent:"projects",label:"S/",chip:"LOG",kind:"fog",view:"projects",path:"~/projects/s",type:"notes",note:"[SCAN]",quote:"I asked for JSON first. No more retries."},
 w:{parent:"projects",label:"W/",chip:"LOG",kind:"fog",view:"projects",path:"~/projects/w",type:"notes",note:"[SCAN]",quote:"Just 13.9% on the fraud cases."},
 contact:{parent:"hub",label:"contact",kind:"dir",icon:"mail",cmd:"contact",path:"contact"},
 mail:{parent:"contact",label:contactMail,short:"mail",kind:"exit",href:"mailto:"+contactMail,path:"mailto"},
 linkedin:{parent:"contact",label:"linkedin",kind:"exit",href:"https://www.linkedin.com/in/bolin-zhu/",path:"linkedin.com"},
 github:{parent:"contact",label:"github",kind:"exit",href:"https://github.com/zhu-bolin",path:"github.com"},
 resume:{parent:"contact",label:"resume.pdf",short:"resume",kind:"exit",href:"Bolin-Zhu-Resume.pdf",path:"resume.pdf"}
};
const TERMINAL_FILES={motd:["What did the average hide?"],whoami:biography,history:background,"001":journal,
 sentiment:["# Financial sentiment","I gave four models 339 sentences. FinBERT averaged 95.6% accuracy, with a median time of 9 ms per sentence.","Try cd sentiment to compare all six runs."],
 fraud:["# Fraud coverage","I gave fraud its own cutoff. Coverage on fraud went from 13.9% to 95.0% while the overall number barely moved.","Try cd fraud and switch between the two."]};
TERMINAL_FILES.a=TERMINAL_FILES.fraud;
const rootList=["home/  projects/  blog/  about/"];
const TERMINAL_DIRS={"":rootList,home:rootList,projects:["sentiment/   [LIVE]  financial sentiment","fraud/       [LIVE]  fraud coverage","s/           [LOG]   scan to read","w/           [LOG]   scan to read"],blog:["001   The second request"],about:["whoami  history"]};
const CD_TARGETS={"":"home","..":"home",home:"home",projects:"projects",blog:"blog",about:"about",sentiment:"sentiment",nlp:"sentiment",risk:"fraud",fraud:"fraud","001":"post001",a:"fraud",s:"projects",w:"projects"};
const own=v=>Object.assign(Object.create(null),v);
function viewForPath(url){
 if(!url.startsWith("#/"))return null;
 const key=url.replace(/\/+$/,"")||"#";
 return Object.keys(SITE_VIEWS).find(k=>SITE_VIEWS[k].url.replace(/\/+$/,"")===key)||null;
}
function currentURL(){
 const h=location.hash||"#/";
 // addresses from the previous version of the site
 const old={"#llm-evaluation":"#/projects/sentiment","#fraud-uncertainty":"#/projects/fraud","#work":"#/projects","#kpi-catalog":"#/projects","#delivery-pipeline":"#/projects","#audio-pipeline":"#/projects","#roblox-games":"#/about","#court":"#/about","#experience":"#/about","#about":"#/about","#read":"#/","#bz":"#/","#top":"#/"};
 return old[h]||h
}
function missingPath(hash){const full="~"+hash.slice(1);return {full,short:full.slice(0,26)}}
