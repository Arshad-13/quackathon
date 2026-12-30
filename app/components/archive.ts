import * as T from "three";
import {RoundedBoxGeometry} from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const tau=Math.PI*2;
export function archive(canvas:HTMLCanvasElement){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-4,4,4,-4,.1,50);
 camera.position.z=12;
 const material=(color:string)=>new T.MeshStandardMaterial({color,roughness:.62});
 const honey=material("#ffbd32"),bronze=material("#aa5322"),orange=material("#ff7814"),dark=material("#472419"),ink=material("#123633"),white=material("#fff5d7"),teal=material("#5fb7a2"),page=material("#ffdfa0");
 function group(parent:T.Object3D,x=0,y=0,z=0){
 const g=new T.Group();parent.add(g);g.position.set(x,y,z);return g
 }
 function mesh(parent:T.Object3D,geometry:T.BufferGeometry,m:T.Material,x:number,y:number,z:number){
 const obj=new T.Mesh(geometry,m);parent.add(obj);obj.position.set(x,y,z);return obj
 }
 const sphere=new T.SphereGeometry(1,40,28);
 function oval(p:T.Object3D,m:T.Material,x:number,y:number,z:number,w:number,h=w,d=w){
 const o=mesh(p,sphere,m,x,y,z);o.scale.set(w,h,d);return o
 }
 function ring(p:T.Object3D,m:T.Material,x:number,y:number,z:number,r:number,s:number){
 return mesh(p,new T.TorusGeometry(r,s,10,64),m,x,y,z)
 }
 const world=group(scene);
 const duck=group(world,.73,.8);
 const head=group(duck,0,.32);
 oval(head,honey,0,0,0,1.04,.98,1);
 oval(head,orange,-.13,-.39,.88,.5,.14,.38);
 oval(head,orange,-.13,-.48,.84,.41,.09,.31);
 for(const side of [-1,1]){
 oval(head,dark,side*.55,.05,.85,.13,.17,.1);
 oval(head,white,side*.55-.03,.11,.94,.037);
 }
 // One oversize optical eyepiece
 const lens=group(head,-.47,.08,.95);
 lens.rotation.y=-.25;
 ring(lens,bronze,0,0,0,.48,.084);ring(lens,honey,0,0,.06,.46,.042);
 oval(lens,ink,0,0,.015,.44,.44,.13);
 oval(lens,teal,0,0,.1,.31,.31,.09);
 oval(lens,ink,0,0,.16,.205,.205,.065);
 oval(lens,white,-.115,.14,.225,.067);
 oval(lens,white,.11,.01,.24,.032);
 const hat=group(head,.06,.75,0);
 hat.rotation.z=-.12;
 oval(hat,dark,0,0,.14,.98,.095,1.04);
 oval(hat,bronze,0,.07,0,.84,.47,.84);
 oval(hat,dark,0,.51,0,.11,.075,.11);
 oval(duck,honey,.14,-.64,-.15,.85,.74,.81);
 oval(duck,orange,.55,-1.24,.15,.28,.1,.31);
 oval(duck,orange,-.25,-1.24,.15,.28,.1,.31);
 oval(duck,dark,0,-.44,.02,.84,.21,.84);
 ring(duck,bronze,.05,-.71,.66,.2,.045);
 oval(duck,teal,.05,-.71,.66,.16,.16,.05);
 const wings=[-1,1].map(side=>{
 const g=group(duck,side*.55,-.56,-.3);
 for(let j=0;j<2;j++){
 const wing=group(g);wing.rotation.z=side*(j?-.35:-.97);
 oval(wing,honey,0,.66,0,.29,.86,.12);
 oval(wing,white,0,.69,.042,.248,.78,.104);
 }
 return g
 });
 const book=group(world,0,-2.09,.1);
 book.rotation.set(.56,-.04,-.08);
 for(const side of [-1,1]){
 const cover=mesh(book,new RoundedBoxGeometry(3.04,.2,3.15,3,.09),bronze,side*1.49,-.22,0);cover.rotation.z=side*.075;
 // Pages bow out from a shared binding.
 for(let layer=0;layer<=10;layer++){
 const geo=new T.PlaneGeometry(2.85,2.93,36,1);
 geo.rotateX(-Math.PI/2);
 const pos=geo.attributes.position;
 for(let i=0;i<pos.count;i++){
 const u=(pos.getX(i)+1.425)/2.85;
 pos.setX(i,side*u*(2.9-layer*.014));
 pos.setY(i,-.14+layer*.029+.26*u+Math.sin(u*3.5)*(.08+.028*layer));
 }
 geo.computeVertexNormals();
 const paper=layer===10?white:layer%2?page:material("#e2a655");
 paper.side=T.DoubleSide;mesh(book,geo,paper,0,0,0)
 }
 for(let i=0;i<7;i++){
 const mark=mesh(book,new T.BoxGeometry(i%3===0?.72:1.13,.014,.044),page,side*1.42,.662,-.96+i*.3);
 mark.rotation.z=side*.015;
 }
 }
 mesh(book,new T.BoxGeometry(.25,.02,1.35),teal,.48,.47,1.23).rotation.x=.12;
 const globe=group(world,-2.15,.02,-.55);
 const wire=new T.MeshBasicMaterial({color:"#ba8844"});
 for(let j=0;j<6;j++)ring(globe,wire,0,0,0,.74,.012).rotation.y=j*Math.PI/6;
 for(let i=-2;i<3;i++)ring(globe,wire,0,i*.26,0,Math.sqrt(.74**2-(.26*i)**2),.012).rotation.x=Math.PI/2;
 globe.rotation.z=.27;
 const path=new T.CatmullRomCurve3([new T.Vector3(-.4,-1.55,1.6),new T.Vector3(-1.76,-.73,1.53),new T.Vector3(-1.4,.5,1.36),new T.Vector3(-2.16,1.57,.22),new T.Vector3(-1.25,2.49,-.6)]);
 const slips=Array.from({length:4},()=>{
 const slip=group(world);
 mesh(slip,new RoundedBoxGeometry(.88,.52,.032,2,.015),white,0,0,0);
 for(let i=0;i<3;i++)mesh(slip,new T.BoxGeometry(i===2?.32:.57,.037,.01),i===0?teal:bronze,i===2?-.13:0,.105-i*.105,.021);
 return slip
 });
 const light=new T.HemisphereLight(0xfff5ec,0xffbb8f,1.55);scene.add(light);
 const key=new T.DirectionalLight(0xfff4de,2.24);key.position.set(-3,5,4);scene.add(key);
 const rim=new T.DirectionalLight(0xffd07b,2.6);rim.position.set(3,3,-3);scene.add(rim);
 const pointer=new T.Vector2();
 const move=(e:PointerEvent)=>{const b=canvas.getBoundingClientRect();pointer.set((e.clientX-b.left)/b.width-.5,(e.clientY-b.top)/b.height-.5)};
 const reset=()=>pointer.set(0,0);
 canvas.addEventListener("pointermove",move);canvas.addEventListener("pointerleave",reset);
 let spin=0,frame=0,time=0,last=0,visible=true;
 const quack=()=>{spin=1};
 window.addEventListener("quack",quack);
 function render(now:number){
 frame=requestAnimationFrame(render);
 if(!visible||now-last<(canvas.clientWidth<500?32:16))return;
 const delta=Math.min(.06,(now-last)/1000);last=now;
 const still=matchMedia("(prefers-reduced-motion: reduce)").matches||canvas.dataset.paused==="true";
 if(!still)time+=delta;
 const t=time;
 if(!still)spin=Math.max(0,spin-delta);
 light.intensity=document.documentElement.dataset.theme==="light"?2.12:1.55;
 world.rotation.y=still?0:pointer.x*.29;
 duck.position.y=.78+.115*Math.sin(2*t);
 duck.rotation.y=-.43+Math.sin(t)*.1+spin*tau;
 head.rotation.x=.24+Math.sin(1.4*t)*.11+(still?0:pointer.y*.36);
 lens.scale.setScalar(.97+.06*Math.sin(3*t));
 wings.forEach((w,i)=>w.rotation.x=.3*Math.sin(t*15+i*.3));
 globe.rotation.y=t*.21;
 slips.forEach((s,i)=>{
 const u=(t*.117+i*.25+.06)%1;
 s.position.copy(path.getPoint(u));s.rotation.set(.25*Math.cos(t+i),.4*Math.sin(u*tau),.45*Math.sin(u*9));
 s.scale.setScalar(Math.min(1,u*10,(1-u)*10));
 });
 renderer.render(scene,camera);
 }
 const resize=new ResizeObserver(()=>{renderer.setPixelRatio(Math.min(2,window.devicePixelRatio));renderer.setSize(canvas.clientWidth,canvas.clientHeight,false)});
 resize.observe(canvas);
 const view=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting});view.observe(canvas);
 render(performance.now()+40);
 return ()=>{cancelAnimationFrame(frame);view.disconnect();resize.disconnect();window.removeEventListener("quack",quack);canvas.removeEventListener("pointermove",move);canvas.removeEventListener("pointerleave",reset);scene.traverse(obj=>{if(obj instanceof T.Mesh){obj.geometry.dispose();obj.material.dispose()}});renderer.dispose()}
}
