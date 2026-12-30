import * as T from "three";
import {RoundedBoxGeometry} from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const tau=Math.PI*2;
export function archive(canvas:HTMLCanvasElement){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-4,4,4,-4,.1,50);
 camera.position.z=12;
 const material=(color:string)=>new T.MeshStandardMaterial({color,roughness:.62});
 const honey=material("#ffbd32"),bronze=material("#aa5322"),dark=material("#472419"),ink=material("#123633"),white=material("#fff5d7"),teal=material("#5fb7a2"),page=material("#ffdfa0");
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
 const pip=group(world,.9,.9);
 const walnut=material("#63351e"),shade=material("#281914"),brass=material("#d59236");
 const signal=material("#75dec2");
 const iris=material("#ffbe2b");
 const pupil=material("#12201e");
 const body=group(pip);
 oval(body,walnut,0,0,0,1.22,1.18,1.03);
 ring(body,brass,0,0,0,1.192,.043);
 const antenna=group(body,-.38,1.02,0);
 mesh(antenna,new T.CylinderGeometry(.033,.045,.53),brass,0,.25,0);
 oval(antenna,bronze,0,.02,0,.13);
 oval(antenna,signal,0,.56,0,.112);
 const arms=[-1,1].map(side=>{
 const mount=group(body,side*1.09,-.075,0);
 oval(mount,brass,side*.09,0,0,.21,.4,.36);
 oval(mount,shade,side*.12,0,.29,.155);
 oval(mount,honey,side*.12,0,.39,.095);
 const upper=group(mount,side*.12,0,.35);
 mesh(upper,new T.CylinderGeometry(.052,.058,.74),brass,0,-.37,0);
 const elbow=group(upper,0,-.74);
 oval(elbow,bronze,0,0,0,.15);oval(elbow,honey,0,0,.09,.11);
 mesh(elbow,new T.CylinderGeometry(.048,.075,.62),honey,0,-.32,0);
 const hand=group(elbow,0,-.62);
 oval(hand,shade,0,0,0,.11);
 for(const sign of [-1,1]){
 const finger=group(hand);
 finger.rotation.z=sign*.64;
 mesh(finger,new T.CylinderGeometry(.045,.035,.23),honey,0,-.107,0);
 oval(finger,honey,0,-.211,0,.038)
 }
 return {side,upper,elbow,hand}
 });
 const lens=group(body,0,0,.63);
 oval(lens,shade,0,0,.02,1.025,1.025,.42);
 ring(lens,brass,0,0,.2,.923,.105);
 ring(lens,honey,0,0,.31,.913,.037);
 for(let i=0;i<20;i++){
 const mark=group(lens);mark.rotation.z=tau*i/20;
 mesh(mark,new T.BoxGeometry(.026,i%5===0?.108:.049,.025),honey,0,.785,.307);
 }
 ring(lens,bronze,0,0,.37,.67,.065);
 ring(lens,honey,0,0,.43,.653,.032);
 oval(lens,iris,0,0,.415,.616,.616,.217);
 const aperture=group(lens,0,0,.63);
 oval(aperture,pupil,0,0,0,.4,.4,.125);
 ring(aperture,ink,0,0,.015,.385,.024);
 oval(lens,white,-.207,.206,.721,.117);
 oval(lens,signal,.148,-.123,.717,.056);
 const beamMaterial=new T.MeshBasicMaterial({color:0x79ebcc,transparent:true,opacity:0,depthWrite:false,side:T.DoubleSide});
 const beam=mesh(world,new T.ConeGeometry(.41,1,24,1,true),beamMaterial,0,0,0);
 const tip=new T.Vector3(),end=new T.Vector3(),axis=new T.Vector3(0,1,0);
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
 const move=(e:PointerEvent)=>{lastInput=time;const b=canvas.getBoundingClientRect();pointer.set((e.clientX-b.left)/b.width-.5,(e.clientY-b.top)/b.height-.5)};
 const reset=()=>pointer.set(0,0);
 canvas.addEventListener("pointermove",move);canvas.addEventListener("pointerleave",reset);
 let zoom=0,lastIndex=-1,changed=0,lastInput=0,spin=0,frame=0,time=0,last=0,visible=true;
 const inspect=()=>{spin=1};
 window.addEventListener("inspect",inspect);
 let dirty=true;
 const reduced=matchMedia("(prefers-reduced-motion: reduce)");
 function render(now:number){
 frame=requestAnimationFrame(render);
 if(!visible||now-last<(canvas.clientWidth<500?32:16))return;
 const entering=canvas.dataset.enter==="true";
 const frozen=reduced.matches||(!entering&&canvas.dataset.paused==="true");
 if(frozen&&!dirty)return;
 dirty=!frozen;
 const delta=Math.min(.06,(now-last)/1000);last=now;
 const still=frozen;
 if(!still)time+=delta;
 const t=time;
 if(!still)spin=Math.max(0,spin-delta);
 light.intensity=document.documentElement.dataset.theme==="light"?2.12:1.55;
 world.rotation.y=still?0:pointer.x*.29;
 const index=Number(canvas.dataset.index||0);
 if(index!==lastIndex){lastIndex=index;changed=t}
 const phase=t-changed;
 const resting=still?0:T.MathUtils.smoothstep(t-lastInput,16,23);
 const scan=still?0:T.MathUtils.smoothstep(phase,.15,1.2)*(1-T.MathUtils.smoothstep(phase,1.9,2.42));
 const reaction=still?0:Math.max(0,1-Math.abs(phase-2.8)*1.32);
 const status=canvas.dataset.status;
 const nod=status==="holds"?reaction:0;
 const recoil=status==="broken"?reaction:0;
 const puzzled=status==="unchecked"?Math.sin(phase*6)*reaction:0;
 const close=still?0:index===5?T.MathUtils.smoothstep(phase,3.85,4.85):0;
 const finish=Math.sin(close*Math.PI);
 pip.position.set(.9-.31*scan+.14*recoil,.92+.103*Math.sin(2*t)-.22*scan+.21*recoil-.37*resting,0);
 pip.rotation.z=.06*Math.sin(t)+.19*scan+.4*puzzled;
 body.rotation.y=-.32-.27*scan+(still?0:pointer.x*.56)+tau*(spin+close);
 body.rotation.x=.15+.062*Math.sin(t*1.4)+(still?0:pointer.y*.43)+.21*nod+.18*resting;
 antenna.rotation.z=.31+.18*Math.sin(2*t);
 aperture.scale.setScalar(Math.max(.05,.94+.06*Math.sin(3*t)-.32*scan-.8*finish-.19*resting+.13*puzzled));
 iris.color.set(status==="broken"&&phase>2.25?"#ee6842":"#ffbc27");
 iris.emissive.setHex(0xffb52b);iris.emissiveIntensity=.5*nod;
 signal.emissive.setHex(0x31bba6);signal.emissiveIntensity=scan;
 arms.forEach(({side,upper,elbow,hand})=>{
 upper.rotation.z=side*(.55+.14*Math.cos(t*2)+.22*finish+(side<0?.85*scan:0));
 elbow.rotation.z=-side*(1.04+.14*Math.sin(t*2)-.75*scan);
 hand.rotation.z=side*.2*Math.sin(3*t);
 });
 lens.getWorldPosition(tip);
 world.worldToLocal(tip);
 end.set(-1.39,.36+.35*Math.sin(phase*3),1.28);
 beam.position.lerpVectors(tip,end,.5);
 beam.scale.y=tip.distanceTo(end);
 beam.quaternion.setFromUnitVectors(axis,tip.sub(end).normalize());
 beamMaterial.opacity=.22*scan;
 globe.rotation.y=t*.21;
 slips.forEach((s,i)=>{
 const u=(t*.117+i*.25+.06)%1;
 s.position.copy(path.getPoint(u));s.rotation.set(.25*Math.cos(t+i),.4*Math.sin(u*tau),.45*Math.sin(u*9));
 s.scale.setScalar(Math.min(1,u*10,(1-u)*10));
 });
 if(entering&&!reduced.matches){
 zoom=Math.min(1,zoom+delta/.76);
 const progress=T.MathUtils.smoothstep(zoom,0,1);
 book.rotation.x=.56+progress*.95;
 camera.zoom=1+progress*3.8;
 camera.position.set(-progress*1.16,-progress*2.09,12);
 camera.updateProjectionMatrix();
 }
 renderer.render(scene,camera);
 }
 const observer=new MutationObserver(()=>{dirty=true});observer.observe(canvas,{attributes:true,attributeFilter:["data-index","data-paused","data-enter"]});observer.observe(document.documentElement,{attributes:true,attributeFilter:["data-theme"]});
 const resize=new ResizeObserver(()=>{dirty=true;renderer.setPixelRatio(Math.min(2,window.devicePixelRatio));renderer.setSize(canvas.clientWidth,canvas.clientHeight,false)});
 resize.observe(canvas);
 const view=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting});view.observe(canvas);
 render(performance.now()+40);
 return ()=>{cancelAnimationFrame(frame);observer.disconnect();view.disconnect();resize.disconnect();window.removeEventListener("inspect",inspect);canvas.removeEventListener("pointermove",move);canvas.removeEventListener("pointerleave",reset);scene.traverse(obj=>{if(obj instanceof T.Mesh){obj.geometry.dispose();obj.material.dispose()}});renderer.dispose()}
}

