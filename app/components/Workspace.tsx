"use client";
import {createContext,useContext,useState,useEffect,useRef,type ReactNode} from "react";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {AnimatePresence,MotionConfig,motion} from "motion/react";
import {Sun,Moon,Menu,X,Volume2,VolumeX,Check,RotateCcw} from "lucide-react";

type Notice={text:string;undo?:()=>void};
type Controls={notify:(n:Notice)=>void;setActivity:(a:ReactNode)=>void};
const Context=createContext<Controls|null>(null);
export function useIsland(){return useContext(Context)!}

export function Mark(){
return <svg className="mark" viewBox="0 0 40 40" aria-hidden="true">
{[33,25,17].map((x,i)=><path key={i} fill="currentColor" d={`M9 ${7+i*9}h${x-9}l-3 6H6Z`}/>)}
<circle cx="28" cy="27" r="7" fill="var(--sea)"/><path d="m24 27 3 3 5-6" stroke="var(--bg)" strokeWidth="2.5" fill="none"/></svg>
}

function useEffects(){
 const [sound,setSound]=useState(false);
 const audio=useRef<AudioContext|null>(null);
 useEffect(()=>{
 if(!sound)return;
 function click(e:MouseEvent){
 if(!(e.target as Element).closest('button,a,summary')||!window.AudioContext)return;
 const ctx=audio.current??=new AudioContext();
 const pulse=ctx.createOscillator(), gain=ctx.createGain();
 pulse.type="triangle";pulse.frequency.value=720;
 pulse.frequency.exponentialRampToValueAtTime(160,ctx.currentTime+.042);
 gain.gain.value=.055;gain.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+.055);
 pulse.connect(gain).connect(ctx.destination);pulse.start();pulse.stop(ctx.currentTime+.06);
 }
 document.addEventListener("click",click);
 return ()=>document.removeEventListener("click",click)
 },[sound]);
 return {sound,setSound}
}
export function Workspace({children}:{children:ReactNode}){
const path=usePathname();
const [light,setLight]=useState(false),[open,setOpen]=useState(false),[small,setSmall]=useState(false);
const [notice,notify]=useState<Notice|null>(null),[activity,setActivity]=useState<ReactNode>(null);
const {sound,setSound}=useEffects();
const nav=useRef<HTMLElement>(null);
useEffect(()=>{
 setLight(document.documentElement.dataset.theme==="light");
 let last=0,keys="";
 function scroll(){const y=window.scrollY;if(Math.abs(y-last)>12||y<40){setSmall(y>150&&y>last);last=y}}
 function close(e:PointerEvent){if(!nav.current?.contains(e.target as Node))setOpen(false)}
 function key(e:KeyboardEvent){
 if(e.key==="Escape")setOpen(false);
 if((e.target as Element).closest("input,textarea,select"))return;
 keys=(keys+e.key.toLowerCase()).slice(-3);
 if(keys==="pip"){notify({text:"Pip is on the case."});window.dispatchEvent(new Event("inspect"))}
 }
 window.addEventListener("scroll",scroll);document.addEventListener("pointerdown",close);document.addEventListener("keydown",key);
 return ()=>{window.removeEventListener("scroll",scroll);document.removeEventListener("pointerdown",close);document.removeEventListener("keydown",key)}
},[]);
useEffect(()=>{setOpen(false);setSmall(false);notify(null)},[path]);
useEffect(()=>{if(notice){const timer=setTimeout(()=>notify(null),notice.undo?6500:1900);return()=>clearTimeout(timer)}},[notice]);
function theme(e:React.MouseEvent){
 const root=document.documentElement;
 root.style.setProperty("--origin",e.clientX+"px "+e.clientY+"px");
 function switchMode(){
 root.dataset.theme=light?"dark":"light";setLight(!light);
 try{localStorage.setItem("factlock.theme",root.dataset.theme)}catch{}
 }
 if(document.startViewTransition&&!matchMedia("(prefers-reduced-motion: reduce)").matches)document.startViewTransition(switchMode).ready.catch(()=>{});
 else switchMode()
}
const compact=small&&!open;
return <MotionConfig reducedMotion="user" transition={{type:"spring",stiffness:365,damping:31}}>
<Context.Provider value={{notify,setActivity}}>
<div className="dock"><motion.nav layout ref={nav} className="island" aria-label="Main" style={{borderRadius:32}}>
<motion.div layout="position" className="bar">
<Link href="/" className="brand" aria-label="FactLock home">{compact||activity?<img src="/pip.svg" width="36" alt="Pip"/>:<Mark/>}{!compact&&!activity&&"FactLock"}</Link>
{!open&&notice?<span role="status" className="notice">{notice.text}{notice.undo&&<button onClick={()=>{notice.undo?.();notify(null)}}><RotateCcw/> Undo</button>}</span>:!open&&activity?activity:
!compact&&<div className="navlinks">{["/build","/results"].map((url,i)=><Link aria-current={path===url?"page":undefined} key={url} href={url}>{["Builder","Results"][i]}</Link>)}</div>}
<button onClick={theme} className="dial" aria-label={light?"Use dark mode":"Use light mode"}>{light?<Moon/>:<Sun/>}</button>
<button aria-expanded={open} aria-label={open?"Close menu":"Open menu"} onClick={()=>setOpen(!open)}>{open?<X/>:<Menu/>}</button>
</motion.div>
<AnimatePresence>{open&&<motion.div initial={{opacity:0,y:-8}} animate={{opacity:1,y:0}} exit={{opacity:0}} className="menu" onClick={e=>{if((e.target as Element).closest("a"))setOpen(false)}}>
<Link href="/">Home</Link><Link href="/build">Plan builder</Link><Link href="/results">Verification results</Link><Link href="/build#import">Import plan</Link><Link href="/build#export">Download plan</Link>
<button onClick={()=>setSound(!sound)}>{sound?<Volume2/>:<VolumeX/>} Sound {sound?"on":"off"}</button>
</motion.div>}</AnimatePresence>
</motion.nav></div>
<main key={path}>{children}</main>
</Context.Provider></MotionConfig>
}
