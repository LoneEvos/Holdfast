#version 300 es
precision highp float; precision highp int;
uniform sampler2D prev; uniform int frame; uniform vec2 res; uniform int zero;
out vec4 o;
uint seed;
float rnd(){ seed=seed*747796405u+2891336453u; uint w=((seed>>((seed>>28u)+4u))^seed)*277803737u; return float((w>>22u)^w)/4294967296.; }
float h1(vec3 p){ p=fract(p*.3183+vec3(.1,.17,.13)); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f);
 return mix(mix(mix(h1(i),h1(i+vec3(1,0,0)),f.x),mix(h1(i+vec3(0,1,0)),h1(i+vec3(1,1,0)),f.x),f.y),mix(mix(h1(i+vec3(0,0,1)),h1(i+vec3(1,0,1)),f.x),mix(h1(i+vec3(0,1,1)),h1(i+vec3(1,1,1)),f.x),f.y),f.z); }
float box(vec3 p,vec3 b,float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
float cyl(vec3 p,float r,float h,float e){ vec2 d=abs(vec2(length(p.xz),p.y))-vec2(r,h)+e; return min(max(d.x,d.y),0.)+length(max(d,0.))-e; }
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
vec2 U(vec2 a,vec2 b){ return a.x<b.x?a:b; }
// materials: 1 wall 2 steel 3 label 4 cap 5 powder 6 clear 7 crust 8 bagprint 9 leaves 10 wrapper 11 white plastic 12 kraft 13 cardboard 14 tape 15 milk plastic 16 pulp 17 egg 18 clip 19 blue cap 20 dark lid
vec2 jar1(vec3 p){
 vec2 r=vec2(abs(cyl(p-vec3(0,.8,0),.6,.8,.1))-.012,6.);
 r=U(r,vec2(cyl(p-vec3(0,.66,0),.565,.6,.08),5.));
 r=U(r,vec2(cyl(p-vec3(0,.72,0),.622,.46,.01),3.));
 float a=atan(p.x,p.z); r=U(r,vec2(cyl(p-vec3(0,1.83,0),.57+.012*cos(a*44.),.23,.05)*.8,4.));
 return r; }
vec2 jars(vec3 p){ vec2 r=jar1(p-vec3(-.1,0,.35)); r=U(r,jar1(p-vec3(-1.02,0,-.75))); return U(r,jar1(p-vec3(.95,0,-.7))); }
vec2 bread(vec3 p){
 p.xz=rot(.22)*p.xz; p.x+=.25; vec3 q=p-vec3(0,.62,0);
 float body=box(q,vec3(1.42,.6,.62),.22); float top=box(q-vec3(0,.42,0),vec3(1.5,.42,.76),.4);
 float loaf=smin(body,top,.25); float n=vn(p*vec3(5,6,5));
 vec2 r=vec2(loaf+.03*n-.015*smoothstep(.72,.9,vn(p*17.)),7.);
 float w=.035*sin(p.x*9.+3.*vn(p*2.))*vn(p*3.+4.)+.03*vn(p*6.);
 float bag=loaf-.07-w; r=U(r,vec2(abs(bag)-.012,abs(p.x+.1)<.62?8.:6.));
 vec3 t=p-vec3(1.62,.62,0); float k=mix(.46,.13,smoothstep(-.25,.2,t.x)); k=mix(k,.42,smoothstep(.28,.85,t.x));
 float a=atan(t.y,t.z); float tail=max(length(t.yz*vec2(1.,1.5))-k-.03*sin(a*9.+t.x*3.),abs(t.x-.25)-.55);
 r=U(r,vec2(tail*.55,15.)); r=U(r,vec2(box(t-vec3(.22,0,0),vec3(.06,.2,.17),.03),18.)); return r; }
float leaf(vec3 p,float s,float m){ vec3 q=p*s; vec3 id=floor(q); vec3 f=fract(q)-.5; float h=h1(id+m*7.3),g=h1(id.zxy+3.1+m);
 f.xy=rot(h*6.28)*f.xy; f.yz=rot(g*6.28)*f.yz; f.y+=.5*f.x*f.x-.25*f.z*f.z+.05*sin(f.z*14.); float e=length(f.xz*vec2(1.,1.5))-.47; return max(e,abs(f.y)-.028)/s*.55; }
vec2 greens(vec3 p){
 p.xz=rot(-.2)*p.xz; vec3 q=p-vec3(0,.72,0); float taper=1.+.07*(q.y); q.xz/=taper;
 float outer=box(q,vec3(1.5,.7,1.),.2); vec2 r=vec2(abs(outer)-.012,6.);
 float inside=box(q-vec3(0,-.06,0),vec3(1.4,.58,.9),.15);
 if(inside<.2){ float l=min(leaf(p,2.1,0.),min(leaf(p+vec3(.23,.11,.19),2.5,1.),leaf(p-vec3(.17,.21,.09),1.8,2.))); r=U(r,vec2(max(l,inside),9.)); r=U(r,vec2(inside+.28+.1*vn(p*5.),9.)); } else r=U(r,vec2(inside,9.));
 r=U(r,vec2(box(q-vec3(0,.34,0),vec3(1.62,.028,1.12),.02),6.));
 r=U(r,vec2(box(q-vec3(.1,-.2,1.),vec3(.78,.3,.018),.01),3.)); return r; }
float bar(vec3 p){ float e=smoothstep(1.02,1.22,abs(p.x)); return (box(p,vec3(1.32,.15-.125*e,.58),.02)-.006*sin(p.x*60.)*e)*.75; }
vec2 bars(vec3 p){ vec3 s=p+vec3(.3,0,-.15); float d=bar(s-vec3(0,.16,0)); d=min(d,bar(s-vec3(.07,.475,.04))); d=min(d,bar(s-vec3(-.06,.79,-.03))); d=min(d,bar(s-vec3(.05,1.105,.02)));
 vec3 q=p-vec3(.98,1.36,-.85); q.xy=rot(-.07)*q.xy; d=min(d,bar(vec3(q.y,q.z,q.x))); return vec2(d,20.); }
vec2 tub1(vec3 p){ float k=.72+.09*p.y; vec2 r=vec2(cyl(p-vec3(0,.68,0),k,.68,.06)*.95,11.); r=U(r,vec2(cyl(p-vec3(0,1.4,0),.9,.09,.04),11.)); return U(r,vec2(cyl(p-vec3(0,1.49,0),.78,.03,.02),11.)); }
vec2 tubs(vec3 p){ vec2 r=tub1(p-vec3(-.72,0,-.1)); r=U(r,tub1(p-vec3(.98,0,.05))); return U(r,tub1(p-vec3(-.62,1.52,-.15))); }
vec2 sack(vec3 p){ p.xz=rot(.1)*p.xz; float ty=clamp(p.y/2.95,0.,1.); float th=.74*sqrt(max(1.-pow(ty,3.5),.004))*(.86+.14*smoothstep(0.,.25,ty)); vec3 q=p-vec3(0,1.48,0);
 float w=1.12+.05*sin(p.y*2.2+1.)-.05*ty; float d=box(q,vec3(w,1.48,th+.05),min(.2,th*.9)); d-=.05*vn(p*vec3(1.6,2.4,1.6))+.022*vn(p*vec3(7,4,7)); d+=.016*smoothstep(.02,.0,abs(p.y-2.66)); return vec2(d*.62,12.); }
vec2 carton(vec3 p){ p.xz=rot(-.3)*p.xz; vec3 q=p-vec3(0,.95,0); float d=box(q,vec3(1.35,.95,1.),.035); d+=.012*smoothstep(.014,.0,abs(q.z))*step(.9,q.y); vec2 r=vec2(d-.004*vn(p*3.),13.);
 r=U(r,vec2(box(q-vec3(0,.02,0),vec3(1.356,.94,.17),.02),14.)); r=U(r,vec2(box(q-vec3(.0,.965,0),vec3(1.356,.006,.17),.004),14.)); r=U(r,vec2(box(q-vec3(.62,.2,1.),vec3(.46,.34,.012),.006),3.)); return r; }
vec2 jug1(vec3 p){ float t=smoothstep(1.35,2.15,p.y); vec3 q=p-vec3(0,1.05,0); float d=box(q,vec3(mix(.74,.2,t),1.05,mix(.74,.2,t)),mix(.2,.18,t)); d=smin(d,cyl(p-vec3(0,2.15,0),.24,.2,.04),.12);
 vec3 h=p-vec3(.52,1.55,.42); h.xz=rot(.75)*h.xz; float hole=length(vec2(length(vec2(h.x*1.4,h.y))-.0,h.z*.0))-.23; d=max(d,-max(hole,abs(h.z)-.6)*1.); d-=.012*sin(clamp(p.y,.35,1.1)*26.)*.6; 
 vec2 r=vec2(d*.6,15.); r=U(r,vec2(cyl(p-vec3(0,2.42,0),.27,.12,.04),19.)); return U(r,vec2(box(q-vec3(0,-.35,.745),vec3(.5,.36,.012),.01),3.)); }
vec2 jugs(vec3 p){ vec3 a=p-vec3(-.8,0,.1); a.xz=rot(.25)*a.xz; vec3 b=p-vec3(.86,0,-.25); b.xz=rot(-.3)*b.xz; return U(jug1(a),jug1(b)); }
vec2 eggs(vec3 p){ p.xz=rot(.18)*p.xz; vec2 r=vec2(1e9,0.); for(int k=zero;k<3;k++){ vec3 q=p-vec3(.03*float(k),.2+float(k)*.42,0); float w=.07*cos(q.x*10.5)*cos(q.z*10.5); r=U(r,vec2(box(q-vec3(0,w,0),vec3(1.55,.1,1.22),.05)*.55-.01*vn(p*12.),16.)); r=U(r,vec2(box(q-vec3(0,.02,0),vec3(1.6,.035,1.27),.02)*.8,16.)); }
 vec3 q=p-vec3(.06,1.36,0); vec2 c=clamp(round((q.xz-vec2(0.,0.))/.6),vec2(-2.),vec2(2.,2.)); c.y=clamp(c.y,-1.,1.)*1.; vec2 off=c*vec2(.6,.72); vec3 e=vec3(q.x-off.x,q.y,q.z-off.y); e.y*=e.y>0.?.78:.95; r=U(r,vec2((length(e)-.285)*.8,17.)); return r; }
vec2 room(vec3 p){ vec2 r=vec2(p.z+2.4-.02*smoothstep(.03,.0,abs(mod(p.y+1.35,2.9)-1.45)),1.); return r; }
vec2 shelf(vec3 p){ float d=box(p-vec3(0,-.07,-.45),vec3(1e3,.07,1.85),.03); d=min(d,box(p-vec3(0,-.17,1.36),vec3(1e3,.17,.045),.04)); return vec2(d,2.); }
#if SCENE==0
#define OBJ(p) vec2(1e9,0.)
#elif SCENE==1
#define OBJ(p) jars(p)
#elif SCENE==2
#define OBJ(p) (bread((p)/.88)*vec2(.88,1.))
#elif SCENE==3
#define OBJ(p) greens(p)
#elif SCENE==4
#define OBJ(p) U(U(bars(p),vec2(length(p-vec3(0,0,-40.))-.1,6.)),vec2(length(p-vec3(1,0,-40.))-.1,3.))
#elif SCENE==5
#define OBJ(p) tubs(p)
#elif SCENE==6
#define OBJ(p) sack(p)
#elif SCENE==7
#define OBJ(p) carton(p)
#elif SCENE==8
#define OBJ(p) jugs(p)
#elif SCENE==9
#define OBJ(p) eggs(p)
#endif
#define PUT(F,pos,b) { vec3 q=p-(pos); float bd=box(q-vec3(0,b.y,0),b,.0); if(bd<r.x){ if(bd<.25) r=U(r,F(q)); else r.x=min(r.x,bd+.1); } }
vec2 map(vec3 p){
 vec2 r=room(p);
#if SCENE<10
 r=U(r,shelf(p)); { float bd=box(p-vec3(0,1.6,0),vec3(2.3,1.65,1.7),0.); if(bd<r.x){ if(bd<.25) r=U(r,OBJ(p)); else r.x=min(r.x,bd+.1); } }
#else
 r=U(r,shelf(p)); r=U(r,shelf(p-vec3(0,4.1,0))); r=U(r,shelf(p+vec3(0,4.1,0)));
 float post=min(cyl(p-vec3(-8.3,0,1.2),.1,30.,.02),cyl(p-vec3(8.3,0,1.2),.1,30.,.02)); r=U(r,vec2(post,2.));
 vec3 B=vec3(2.,1.6,1.6);
 PUT(sack,vec3(-6.4,4.1,0),B) PUT(carton,vec3(-3.1,4.1,0),B) PUT(jugs,vec3(.4,4.1,0),B) PUT(tubs,vec3(3.9,4.1,0),B) PUT(sack,vec3(6.9,4.1,-.2),B)
 PUT(greens,vec3(-6.3,0,0),B) PUT(bread,vec3(-2.7,0,.1),B) PUT(jars,vec3(.95,0,0),B) PUT(eggs,vec3(4.1,0,0),B) PUT(bars,vec3(7.3,0,0),B)
 PUT(carton,vec3(-5.8,-4.1,0),B) PUT(sack,vec3(-2.6,-4.1,0),B) PUT(sack,vec3(0.1,-4.1,-.2),B) PUT(carton,vec3(3.5,-4.1,0),B) PUT(jugs,vec3(7.,-4.1,0),B)
#endif
 return r; }
vec3 nor(vec3 p){ vec3 n=vec3(0); for(int i=zero;i<4;i++){ vec3 e=.5773*(2.*vec3(float(((i+3)>>1)&1),float((i>>1)&1),float(i&1))-1.); n+=e*map(p+.0015*e).x; } return normalize(n); }
vec3 env(vec3 d){ vec3 c=mix(vec3(.30,.35,.375),vec3(.62,.70,.74),smoothstep(-.6,.9,d.y)); float b=smoothstep(.42,.52,d.y)*smoothstep(.92,.82,d.y)*smoothstep(-.1,.2,d.z); c+=vec3(3.1,3.25,3.3)*b; float s=smoothstep(.80,.9,d.x)*smoothstep(-.3,.1,d.y)*smoothstep(.7,.4,d.y); return c+vec3(1.5,1.6,1.7)*s; }
vec3 lab(float u,float v,vec3 ink){ vec3 c=vec3(.86,.87,.86); if(v>.62) c=ink; float l=step(.5,fract(v*9.))*step(abs(u),.62-.25*h1(vec3(floor(v*9.),2.,1.))); if(v<.56&&v>.12) c=mix(c,vec3(.12,.15,.17),l*.85); return c; }
void mat(float m,vec3 p0,vec3 n,out vec3 a,out float ro,out float sp,out float metal){
 vec3 p=p0;
#if SCENE==2
 if(m>5.5) p/=.88;
#endif
 a=vec3(.8); ro=.5; sp=.04; metal=0.;
 if(m<1.5){ a=vec3(.56,.645,.67); ro=.45; }
 else if(m<2.5){ a=vec3(.62,.65,.67); ro=.28+.1*vn(p*vec3(.6,40.,40.)); metal=1.; }
 else if(m<3.5){
#if SCENE==10
 vec3 q=p; q.y=mod(q.y+.02,4.1); if(q.x<-4.) q-=vec3(-6.3,0,0); else if(q.x<3.) q-=vec3(.85,0,.35); else q-=vec3(3.5,0,0);
#else
 vec3 q=p;
#endif
 float v=clamp((q.y-.28)/.9,0.,1.);
#if SCENE==7
 v=clamp((q.y-.8)/.72,0.,1.);
#endif
 a=lab(sin(q.x*1.1),v,vec3(.75,.12,.07)); ro=.5; }
 else if(m<4.5){ a=vec3(.10,.12,.13); ro=.35; }
 else if(m<5.5){ a=mix(vec3(.80,.68,.44),vec3(.55,.42,.2),smoothstep(.6,.9,vn(p*24.))); a=mix(a,vec3(.2,.32,.08),step(.86,vn(p*31.+4.))); ro=1.; sp=0.; }
 else if(m<7.5){ float s=smoothstep(.70,.84,vn(p*17.)); a=mix(vec3(.36,.17,.06),vec3(.55,.29,.11),vn(p*3.)); a=mix(a,vec3(.80,.66,.42),s); ro=.8; }
 else if(m<8.5){ 
#if SCENE==10
 p.x+=2.7;
#endif
 a=vec3(.80,.50,.05); a=mix(a,vec3(.09,.11,.12),step(.5,fract(p.y*6.))*step(.35,p.y)*step(p.y,1.05)*step(abs(p.x+.25),.36)); ro=.22; }
 else if(m<9.5){ float h=h1(floor(p*2.1)+.5),g=vn(p*2.6); a=mix(vec3(.10,.27,.035),vec3(.32,.50,.10),g); a=mix(a,vec3(.26,.05,.08),step(.72,h)); ro=.55; }

 else if(m<11.5){ float y=mod(p.y,1.52); a=vec3(.82,.84,.84); if(y>.35&&y<1.02) a=vec3(.05,.22,.42); if(y>.5&&y<.62) a=vec3(.85); ro=.35; }
 else if(m<12.5){ float y=mod(p.y,4.1); a=mix(vec3(.60,.44,.27),vec3(.68,.52,.34),vn(p*vec3(9,2,9))); if(y>.75&&y<1.75) a=mix(a,vec3(.07,.13,.16),.88*step(.12,fract(y*2.2))); if(abs(y-2.66)<.02) a=vec3(.85); ro=.85; sp=.02; }
 else if(m<13.5){ a=mix(vec3(.50,.335,.19),vec3(.56,.385,.225),vn(p*vec3(1.5,30.,1.5))); ro=.85; sp=.02; }
 else if(m<14.5){ a=vec3(.62,.45,.26); ro=.18; sp=.05; }
 else if(m<15.5){ a=vec3(.86,.885,.88); ro=.4; }
 else if(m<16.5){ a=mix(vec3(.42,.43,.42),vec3(.52,.53,.51),vn(p*20.)); ro=1.; sp=0.; }
 else if(m<17.5){ a=mix(vec3(.66,.40,.24),vec3(.82,.60,.42),h1(floor(p*1.67)+2.)); ro=.45; }
 else if(m<18.5){ a=vec3(.85,.86,.82); ro=.3; }
 else if(m<19.5){ a=vec3(.05,.22,.48); ro=.3; }
 else { 
#if SCENE==10
 p.x-=7.3;
#endif
 float dots=smoothstep(.66,.70,vn(p*vec3(19.,15.,19.))); bool up=p.z<-.55&&p.y>0.; if(up) p.x=p.y-1.36; else p.x+=.3; a=mix(vec3(.82,.79,.72),vec3(.10,.07,.06),dots); float band=1.-step(.46,abs(p.x)); a=mix(a,vec3(.17,.08,.045),band); float stripe=(1.-step(.3,abs(p.x)))*step(.55,fract(p.x*7.+.5)); a=mix(a,vec3(.8,.75,.66),stripe); ro=.26; }
}
vec3 cosd(vec3 n){ float a=6.2831853*rnd(),z=2.*rnd()-1.; float r=sqrt(1.-z*z); return normalize(n+vec3(r*cos(a),r*sin(a),z)*.999); }
vec3 trace(vec3 ro,vec3 rd){
 vec3 T=vec3(1),L=vec3(0); int thin=0;
 for(int b=zero;b<9;b++){
  float t=.002; vec2 h; bool hit=false;
  for(int i=zero;i<190;i++){ h=map(ro+rd*t); if(h.x<.0006*(1.+t*.15)){hit=true;break;} t+=h.x*.9; if(t>34.)break; }
  if(!hit){ L+=T*env(rd); break; }
  vec3 p=ro+rd*t,n=nor(p);
  if(h.y>5.5&&h.y<6.5){ float c=abs(dot(n,rd)); float F=.04+.96*pow(1.-c,5.); if(rnd()<min(F*1.3,1.)){ if(dot(n,rd)>0.)n=-n; rd=normalize(reflect(rd,n)+.03*(vec3(rnd(),rnd(),rnd())-.5)); ro=p+n*.004; } else { ro=p+rd*(.035/max(c,.3)); T*=vec3(.955,.97,.97); } if(++thin>9) break; continue; }
  vec3 a; float rg,sp,me; mat(h.y,p,n,a,rg,sp,me); if(dot(n,rd)>0.)n=-n; ro=p+n*.003;
  float F=sp+(1.-sp)*pow(1.-max(-dot(n,rd),0.),5.)*(1.-rg*.9);
  if(me>.5||rnd()<F){ vec3 r=reflect(rd,n); rd=normalize(mix(r,cosd(n),rg*rg)); if(me>.5)T*=a; if(dot(rd,n)<0.) rd=reflect(rd,n); } else { rd=cosd(n); T*=a; }
  if(b>3){ float q=max(T.x,max(T.y,T.z)); if(rnd()>q)break; T/=q; }
 }
 return min(L,vec3(9.)); }
void main(){
 ivec2 px=ivec2(gl_FragCoord.xy); seed=uint(px.x)*1973u+uint(px.y)*9277u+uint(frame)*26699u+1u; rnd();
 vec2 uv=(gl_FragCoord.xy+vec2(rnd(),rnd())-.5*res)/res.y;
#if SCENE<10
 vec3 ro=vec3(0,2.5,15.),ta=vec3(0,1.12,0); float f=3.05;
#else
 vec3 ro=vec3(0,2.6,30.),ta=vec3(0,1.9,0); float f=2.55;
#endif
 vec3 w=normalize(ta-ro),u=normalize(cross(w,vec3(0,1,0))),v=cross(u,w); vec3 rd=normalize(uv.x*u+uv.y*v+f*w);
 vec3 c=trace(ro+rd*(ro.z-4.),rd); if(any(isnan(c))||any(isinf(c))) c=vec3(0);
 o=texelFetch(prev,px,0)+vec4(c,1); }
