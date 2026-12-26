// The moving parts of each animated banner, drawn over the banner's own picture on the graphics
// chip. Every movement repeats after 8 seconds, so the loop has no visible jump. Positions are in
// pixels of the picture at the scene's size.

const COMMON = String.raw`precision highp float;uniform sampler2D T;uniform float t;uniform float E;varying vec2 v;
#define P 6.2831853
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p,float py){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float a=mod(i.y,py),b=mod(i.y+1.,py);
return mix(mix(h(vec2(i.x,a)),h(vec2(i.x+1.,a)),f.x),mix(h(vec2(i.x,b)),h(vec2(i.x+1.,b)),f.x),f.y);}
float box(vec2 p,vec4 r,float s){return smoothstep(r.x-s,r.x+s,p.x)*(1.-smoothstep(r.z-s,r.z+s,p.x))*smoothstep(r.y-s,r.y+s,p.y)*(1.-smoothstep(r.w-s,r.w+s,p.y));}
float S(float k,float o){return sin(P*(k*t/8.+o));}
float beam(vec2 p,vec2 o,float a,float w){vec2 d=p-o;float y=d.y;float x=d.x-y*a;return y<0.?0.:exp(-pow(x/(12.+y*w),2.))*exp(-y/170.)*smoothstep(0.,20.,y);}
float goldOf(vec3 c){float l=dot(c,vec3(.3,.59,.11));return smoothstep(.12,.45,c.r-c.b)*smoothstep(.3,.6,l);}
// a slow bob for one floating thing, as a sampling offset
vec2 bob(vec2 p,vec2 o,vec2 r,float a,float k,float f){vec2 d=(p-o)/r;return vec2(0.,a*S(k,f))*(1.-smoothstep(.55,1.25,length(d)));}
// a body that breathes
vec2 breathe(vec2 p,vec2 o,vec2 r,float a){vec2 d=(p-o)/r;return -exp(-dot(d,d)*1.3)*vec2((p.x-o.x)*.018,-a)*(.5+.5*S(2.,.1));}
// fire: the picture's own flame licks upwards
vec2 flame(vec2 p,vec4 r){float m=box(p,r,9.);float up=clamp((r.w-p.y)/(r.w-r.y),0.,1.);
return m*up*vec2((n(vec2(p.x/22.,p.y/24.+t*3.),12.)-.5)*26.,(n(vec2(p.x/16.+9.,p.y/30.+t*2.),8.)-.5)*22.);}
vec3 glow(vec2 p,vec2 o,float r,vec3 k,float a){return k*exp(-length(p-o)/r)*a;}
float fire(float o){return .5+.25*S(5.,o)+.25*S(11.,o*1.7);}
// a four-pointed glint
float star(vec2 d,float s){d=abs(d);return exp(-d.x/s)*exp(-d.y/(s*.13))+exp(-d.y/s)*exp(-d.x/(s*.13))+exp(-length(d)/(s*.3))*.5;}
float wink(vec2 p,vec2 o,float s,float k,float f){return star(p-o,s)*pow(max(0.,S(k,f)),10.);}
// a shine sweeping over gold letters
float shine(vec2 p,vec4 r,float a,float b,float w){float k=smoothstep(a,b,fract(t/8.*2.));if(r.y<330.)k=smoothstep(a,b,fract(t/8.+.4));
return box(p,r,4.)*exp(-pow((p.x+(p.y-r.y)*.5-mix(r.x-150.,r.z+250.,k))/w,2.));}
// sparkles that sit only on bright gold
float glitter(vec2 p,float g){vec2 i=floor(p/g);float a=h(i+3.7),b=h(i+9.1),k=h(i+5.3);vec2 s=(i+.25+.5*vec2(a,b))*g;
return goldOf(texture2D(T,s/W).rgb)*star(p-s,g*.13)*pow(max(0.,sin(P*(t/8.*(k>.5?2.:1.)+a+b))),18.);}
// the web address sign: light running round its edge and out along the wings
vec3 board(vec2 p,vec3 c,vec4 r,vec2 wl,vec2 wr){float l=dot(c,vec3(.3,.59,.11));
 float ed=box(p,vec4(r.x+20.,r.y-6.,r.z-20.,r.y+18.),6.)+box(p,vec4(r.x+20.,r.w-18.,r.z-20.,r.w+6.),6.);
 float w=r.z-r.x,dir=p.y<(r.y+r.w)*.5?p.x-r.x:r.z-p.x+w;float rr=fract(dir/(2.*w)*2.-t/4.);
 vec3 a=(c*1.4+vec3(1.,.6,.2)*.25)*ed*(1.-smoothstep(0.,.12,min(rr,1.-rr)))*smoothstep(.15,.5,l+.15);
 float m=box(p,vec4(wl.x,r.y+22.,wl.y,r.w),6.)+box(p,vec4(wr.x,r.y+22.,wr.y,r.w),6.);float x=p.x<(r.x+r.z)*.5?wl.y-p.x:p.x-wr.x;
 return a+c*m*1.8*pow(.5+.5*sin(P*(x/210.-t*.75)),5.);}
float hue(vec3 c){return smoothstep(.12,.42,max(c.b-c.g,c.b-c.r))*smoothstep(.25,.6,max(c.r,max(c.g,c.b)));}
vec2 wet(vec2 p,float f){return vec2(f*(p.y-560.)*.075*(n(vec2(p.x/98.,p.y/10.+t),8.)-.5)*2.,0.);}
float gleam(vec2 p,float f){return 1.+f*.4*(n(vec2(p.x/65.,p.y/7.5+t*2.),16.)-.45);}
vec3 embers(vec2 p,vec4 keep){vec3 c=vec3(0.);for(int i=0;i<24;i++){float f=float(i);float a=h(vec2(f,1.3)),b=h(vec2(f,7.7)),d=h(vec2(f,3.1));float life=fract(t/8.*(d>.5?2.:1.)+b);
 vec2 e=vec2(a*W.x+36.*sin(P*(life+d)),W.y*.96-life*(330.+b*330.));
 c+=mix(vec3(1.,.5,.1),vec3(.8,.35,1.),step(.66,b))*exp(-length(p-e)/(1.8+d*2.2))*sin(life*3.1416)*1.1*(1.-.75*box(e,keep,10.));}return c;}
`

const SCENES = {
  ring: { size: [2000, 667], keep: [395, 395, 1620, 505], body: String.raw`
 // punching bag swings from its chain
 float bag=smoothstep(752.,775.,p.x)*(1.-smoothstep(862.,888.,p.x))*(1.-smoothstep(285.,375.,p.y));
 q.x-=bag*13.*S(2.,0.)*p.y/300.;
 // the boxer breathes
 vec2 d=(p-vec2(1020.,265.))/vec2(230.,150.);float br=exp(-dot(d,d)*1.3)*(1.-smoothstep(330.,385.,p.y))*smoothstep(885.,925.,p.x);
 q-=br*vec2((p.x-1020.)*.022,-5.)*(.5+.5*S(2.,.1));
 float hd=box(p,vec4(950.,5.,1075.,150.),14.);q.y+=hd*1.6*S(2.,.1);
 // the mane moves a little
 float mane=box(p,vec4(1395.,105.,1500.,290.),25.);q+=mane*vec2(S(2.,p.y/170.),S(1.,p.x/150.))*2.6;
 // smoke drifts
 float sm=box(p,vec4(872.,-20.,950.,84.),12.);
 q.x+=sm*7.*(n(vec2(p.x/40.,p.y/26.+t*1.),8.)-.5)*2.;
 // wet floor
 float txt=box(p,vec4(585.,528.,1365.,628.),14.);float fl=smoothstep(528.,560.,p.y)*(1.-txt);
 q.x+=fl*(p.y-515.)*.075*(n(vec2(p.x/90.,p.y/9.+t*1.),8.)-.5)*2.;
 c=texture2D(T,q/W).rgb;float l=dot(c,vec3(.3,.59,.11));
 float gold=smoothstep(.12,.45,c.r-c.b)*smoothstep(.3,.6,l);
 // lamps
 vec3 warm=vec3(1.,.55,.13);float b=0.;
 b+=beam(p,vec2(167.,62.),.10+.16*S(1.,0.),.24)*(.62+.38*S(3.,.1));
 b+=beam(p,vec2(675.,20.),-.05+.18*S(1.,.3),.24)*(.62+.38*S(2.,.5));
 b+=beam(p,vec2(1243.,24.),.05+.18*S(1.,.55),.24)*(.62+.38*S(2.,.2));
 b+=beam(p,vec2(1840.,66.),-.10+.16*S(1.,.8),.24)*(.62+.38*S(3.,.7));
 float solid=1.-.8*box(p,vec4(885.,15.,1255.,390.),18.);c+=warm*b*.5*solid;
 for(int i=0;i<4;i++){vec2 o=i==0?vec2(167.,55.):i==1?vec2(675.,13.):i==2?vec2(1243.,16.):vec2(1840.,57.);c+=warm*exp(-length((p-o)*vec2(.7,1.))/22.)*(.35+.35*S(3.,float(i)*.27));}
 // neon breathing, and light running out along the wings
 float neon=smoothstep(.1,.4,c.b-c.g)*step(p.y,528.);
 c+=c*neon*(.22+.32*S(2.,.25));
 float wx=abs(p.x-1000.);float w=smoothstep(610.,660.,wx)*(1.-smoothstep(805.,830.,wx))*box(p,vec4(180.,405.,1820.,530.),6.);
 c+=c*w*2.*pow(.5+.5*sin(P*(wx/210.-t*.75)),5.);
 // runner round the sign's edge
 float ed=box(p,vec4(330.,380.,1670.,408.),6.)+box(p,vec4(330.,506.,1670.,528.),6.);
 float dir=p.y<450.?p.x:2000.-p.x;float rr=fract(dir/2000.-t/4.);
 c+=(c*1.4+vec3(1.,.6,.2)*.25)*ed*smoothstep(.12,.0,min(rr,1.-rr))*smoothstep(.15,.5,l+.15);
 // shine across the gold
 float s1=p.x+(p.y-450.)*.5-mix(200.,2300.,smoothstep(0.,.42,fract(t/4.)));
 c+=vec3(1.,.92,.7)*gold*box(p,vec4(395.,398.,1620.,500.),4.)*exp(-pow(s1/50.,2.))*.85;
 float s2=p.x+(p.y-170.)*.5-mix(50.,1150.,smoothstep(.1,.45,fract(t/8.+.55)));
 c+=vec3(1.,.92,.7)*gold*box(p,vec4(265.,5.,725.,335.),4.)*exp(-pow(s2/38.,2.))*.9;
 // light circling the lion's ring
 vec2 r=p-vec2(1522.,203.);float a=atan(r.y,r.x)/P;float rad=length(r);
 float ring=exp(-pow((rad-172.)/7.,2.));float k=fract(a-t/4.);float k2=fract(a-t/4.+.5);
 vec3 rc=mix(vec3(.75,.25,1.),vec3(1.,.65,.15),smoothstep(-60.,60.,r.x));
 c+=rc*ring*(pow(k,9.)*(1.-smoothstep(.955,1.,k))+pow(k2,9.)*(1.-smoothstep(.955,1.,k2)))*1.25*(.35+l);
 c+=rc*exp(-pow((rad-172.)/42.,2.))*.07*(1.+S(2.,0.));
 c+=vec3(1.,.8,.35)*exp(-length(p-vec2(1541.,22.))/16.)*(.45+.45*S(4.,0.));
 c+=vec3(1.,.75,.25)*exp(-length((p-vec2(1592.,184.))*vec2(.6,1.))/6.)*pow(max(0.,S(1.,.1)),6.);
 // cigar tip and new smoke
 vec2 g=p-vec2(937.,95.);c+=vec3(1.,.35,.05)*exp(-length(g)/7.)*(.55+.45*S(3.,0.));
 float up=-g.y;float dr=up*-.22+13.*sin(up/24.-P*t/4.)*smoothstep(0.,60.,up);
 float body=exp(-pow((g.x-dr)/(4.+up*.17),2.))*smoothstep(0.,10.,up);
 float puff=n(vec2(p.x/15.,p.y/17.+t*3.),12.)*.65+n(vec2(p.x/7.,p.y/8.+t*6.),12.)*.35;
 c=mix(c,vec3(.72,.62,.86),clamp(body*smoothstep(.3,.8,puff)*.5,0.,.6));
 // ringside lights and floor glitter
 float cor=box(p,vec4(5.,490.,165.,535.),18.)+box(p,vec4(1845.,490.,1985.,535.),18.);c+=c*cor*.45*sin(P*(t/2.+p.x/130.));
 c*=1.+fl*.4*(n(vec2(p.x/60.,p.y/7.+t*2.),16.)-.45);` },
  panther: { size: [2172, 724], keep: [495, 460, 1730, 545], body: String.raw`
 q+=flame(p,vec4(28.,160.,125.,276.))+flame(p,vec4(226.,268.,296.,326.))*.6+flame(p,vec4(2084.,208.,2172.,286.));
 q+=breathe(p,vec2(690.,175.),vec2(250.,190.),6.)*(1.-smoothstep(300.,420.,p.y));
 q.x+=box(p,vec4(152.,60.,268.,262.),12.)*(p.y-40.)*.05*S(2.,p.y/300.)+box(p,vec4(2012.,80.,2122.,256.),12.)*(p.y-60.)*.05*S(2.,p.y/300.+.4);
 q.x+=box(p,vec4(655.,325.,738.,402.),10.)*(p.y-315.)*.11*S(3.,.2);
 q+=bob(p,vec2(234.,392.),vec2(80.,62.),9.,2.,.0)+bob(p,vec2(350.,378.),vec2(42.,34.),7.,3.,.3)+bob(p,vec2(2008.,428.),vec2(74.,56.),9.,2.,.55)+bob(p,vec2(1815.,430.),vec2(44.,28.),6.,3.,.8);
 q+=box(p,vec4(1745.,-20.,2172.,55.),14.)*vec2(4.,3.)*S(2.,p.x/500.)+box(p,vec4(-10.,-20.,110.,150.),14.)*vec2(4.*S(2.,p.y/260.),0.);
 float fl=smoothstep(582.,612.,p.y)*box(p,vec4(485.,570.,1705.,760.),20.)*(1.-box(p,vec4(685.,585.,1445.,682.),14.));q+=wet(p,fl);
 float fall=box(p,vec4(925.,68.,1115.,300.),12.);q.x+=fall*3.*(n(vec2(p.x/18.,p.y/24.-t*3.),12.)-.5);
 c=texture2D(T,q/W).rgb;float gold=goldOf(c);
 float aqua=smoothstep(.12,.4,c.g-c.r)*smoothstep(.0,.25,c.b-c.r);
 c+=c*fall*aqua*1.7*(n(vec2(p.x/6.,p.y/46.-t*2.5),20.)*.7+n(vec2(p.x/13.,p.y/22.-t*4.),32.)*.5-.42);
 c+=c*hue(c)*step(p.y,582.)*(.16+.28*S(2.,.25));
 c+=c*box(p,vec4(800.,-10.,1345.,66.),8.)*1.1*pow(.5+.5*sin(P*(p.x/120.-t*.75)),4.);
 c+=c*box(p,vec4(865.,285.,1080.,360.),12.)*.8*pow(.5+.5*sin(P*(p.x/90.+t*.75)),4.);
 c+=c*(box(p,vec4(288.,238.,388.,325.),6.)+box(p,vec4(1956.,282.,2062.,342.),6.))*.9*(step(.5,h(floor(p/vec2(17.,14.))+floor(t*2.)))-.4);
 vec3 f=vec3(1.,.5,.08);c+=glow(p,vec2(76.,225.),62.,f,.55*fire(0.))+glow(p,vec2(261.,300.),30.,f,.45*fire(.3))+glow(p,vec2(2130.,250.),58.,f,.5*fire(.6));
 float e=.45+.55*S(2.,.1);vec3 pu=vec3(.85,.3,1.);c+=glow(p,vec2(711.,155.),17.,pu,.95*e)+glow(p,vec2(823.,163.),15.,pu,.95*e);
 c+=vec3(1.,.8,1.)*(wink(p,vec2(711.,155.),30.,2.,.1)+wink(p,vec2(823.,163.),26.,2.,.1)+wink(p,vec2(697.,352.),36.,3.,.4));
 c+=vec3(1.,.9,.65)*(wink(p,vec2(1468.,14.),34.,3.,.1)+wink(p,vec2(478.,385.),30.,2.,.7)+wink(p,vec2(545.,372.),30.,2.,.76)+wink(p,vec2(612.,398.),30.,2.,.82));
 c+=vec3(1.,.93,.72)*glitter(p,64.)*min(1.,box(p,vec4(0.,340.,475.,724.),6.)*(1.-box(p,vec4(385.,340.,520.,600.),6.))+box(p,vec4(1720.,590.,2172.,724.),6.)+box(p,vec4(1900.,390.,2172.,590.),6.));
 c+=vec3(1.,.92,.7)*gold*(shine(p,vec4(495.,460.,1728.,545.),0.,.5,54.)*.85+shine(p,vec4(1095.,60.,1935.,255.),0.,.4,44.)*.9);
 c+=vec3(.9,.7,1.)*smoothstep(.6,.9,c.g)*shine(p,vec4(1240.,205.,1770.,320.),.12,.48,40.)*.5;
 c+=board(p,c,vec4(400.,438.,1797.,578.),vec2(245.,425.),vec2(1770.,1945.));
 c*=gleam(p,fl);` },
  vip: { size: [2172, 724], keep: [760, 460, 1730, 540], body: String.raw`
 q+=breathe(p,vec2(530.,300.),vec2(230.,170.),4.5)*(1.-smoothstep(330.,440.,p.y));
 float cards=box(p,vec4(205.,400.,590.,640.),34.);q+=cards*vec2((p.y-660.)*.012*S(1.,0.),3.5*S(2.,.3));
 float heli=box(p,vec4(1905.,120.,2190.,262.),20.);q+=heli*vec2(3.*S(1.,.2),6.*S(2.,.6));
 float fl=smoothstep(585.,612.,p.y)*box(p,vec4(775.,570.,1840.,760.),24.)*(1.-box(p,vec4(800.,588.,1622.,682.),14.));q+=wet(p,fl);
 q+=box(p,vec4(2085.,-20.,2190.,80.),14.)*vec2(4.,3.)*S(2.,p.x/400.)+box(p,vec4(2085.,265.,2190.,340.),14.)*vec2(3.,2.)*S(2.,p.x/300.+.5);
 c=texture2D(T,q/W).rgb;float gold=goldOf(c),l=dot(c,vec3(.3,.59,.11));
 float man=box(p,vec4(430.,0.,840.,360.),20.);
 c+=c*hue(c)*step(p.y,585.)*(1.-man*.7)*(.18+.32*S(2.,.25));
 c+=c*box(p,vec4(0.,0.,395.,120.),14.)*.35*S(3.,p.x/500.);
 float city=box(p,vec4(1668.,95.,1885.,352.),12.)*(1.-gold);c+=c*city*1.5*smoothstep(.22,.5,l)*(n(vec2(p.x/9.,p.y/11.+t*2.),16.)-.35);
 c+=vec3(1.,.3,.9)*(glow(p,vec2(1787.,58.),13.,vec3(1.),.7*max(0.,S(4.,0.)))+glow(p,vec2(1708.,168.),9.,vec3(1.),.6*max(0.,S(4.,.4))));
 c+=glow(p,vec2(1957.,60.),58.,vec3(.25,.75,1.),.32+.22*S(2.,0.));
 float rot=box(p,vec4(1850.,96.,2190.,172.),8.)*gold;c+=c*rot*1.5*pow(.5+.5*sin(P*(abs(p.x-2015.)/170.-t*2.)),3.);
 c+=glow(p,vec2(2062.,142.),9.,vec3(1.,.15,.1),1.2*step(.6,fract(t)))+glow(p,vec2(1903.,250.),14.,vec3(1.,.75,.4),.5+.4*S(4.,.2));
 vec2 o=p-vec2(388.,618.);float a=atan(o.y/72.,o.x/242.)/P;float swirl=box(p,vec4(138.,535.,645.,700.),12.)*smoothstep(.75,1.05,length(o/vec2(242.,72.)));
 float k=fract(a-t/4.),j=fract(k+.5);c+=(c+vec3(.25,.12,.02))*swirl*smoothstep(.2,.6,l)*2.4*(pow(k,6.)*(1.-smoothstep(.95,1.,k))+pow(j,6.)*(1.-smoothstep(.95,1.,j)));
 float cs=p.x+(p.y-520.)*.6-mix(60.,860.,smoothstep(.1,.45,fract(t/4.+.3)));c+=(c*1.6+.05)*box(p,vec4(175.,385.,602.,665.),8.)*exp(-pow(cs/42.,2.));
 c+=c*box(p,vec4(120.,232.,228.,300.),8.)*1.3*(h(floor(p/7.)+floor(t*4.))-.4);
 for(int i=0;i<10;i++){float f=float(i),r=h(vec2(f,2.));float b=fract(t/8.*(2.+floor(r*3.))+r);float gx=mod(f,2.)<.5?1935.:1967.;
  c+=vec3(1.,.85,.5)*exp(-length(p-vec2(gx+(r-.5)*15.+2.*sin(P*b*2.),484.-b*68.))/1.7)*.8*sin(b*3.14);}
 c+=glow(p,vec2(2126.,534.),40.,vec3(1.,.55,.12),.55*fire(.2));
 c+=vec3(1.,.9,.65)*(wink(p,vec2(1227.,12.),34.,3.,.1)+wink(p,vec2(724.,212.),34.,2.,.5)+wink(p,vec2(798.,326.),32.,2.,.75)+wink(p,vec2(490.,645.),44.,3.,.6)+wink(p,vec2(2053.,398.),26.,2.,.2)+wink(p,vec2(26.,384.),24.,2.,.9));
 float dash=box(p,vec4(772.,374.,858.,404.),4.)+box(p,vec4(1655.,374.,1742.,404.),4.);float dx=abs(p.x-1257.);c+=c*dash*1.8*pow(.5+.5*sin(P*(dx/120.-t)),5.);
 c+=vec3(1.,.92,.7)*gold*(shine(p,vec4(760.,460.,1728.,538.),0.,.5,50.)*.85+shine(p,vec4(820.,92.,1645.,195.),0.,.4,44.)*.9+shine(p,vec4(905.,196.,1592.,358.),.08,.46,44.)*.9);
 c+=board(p,c,vec4(702.,440.,1780.,568.),vec2(590.,735.),vec2(1745.,1888.));
 c*=gleam(p,fl);` },
  vault: { size: [2172, 724], keep: [570, 460, 1655, 540], body: String.raw`
 q+=flame(p,vec4(108.,-14.,208.,74.))+flame(p,vec4(1568.,0.,1652.,92.));
 float cape=(1.-smoothstep(95.,185.,p.x))*box(p,vec4(-40.,95.,400.,262.),20.);q+=cape*vec2(3.*S(2.,p.y/200.),9.*sin(P*(p.x/170.+t/4.)));
 q+=breathe(p,vec2(375.,290.),vec2(200.,150.),5.)*(1.-smoothstep(360.,450.,p.y));
 float lift=box(p,vec4(515.,-40.,692.,200.),26.)*(1.-smoothstep(120.,226.,p.y));q.y+=lift*5.*S(2.,.35);
 q+=bob(p,vec2(33.,348.),vec2(42.,42.),8.,2.,0.)+bob(p,vec2(62.,283.),vec2(24.,24.),6.,3.,.3)+bob(p,vec2(616.,397.),vec2(30.,24.),6.,3.,.6)+bob(p,vec2(540.,608.),vec2(40.,34.),8.,2.,.8)
  +bob(p,vec2(1575.,275.),vec2(26.,24.),7.,3.,.1)+bob(p,vec2(1602.,332.),vec2(30.,28.),8.,2.,.45)+bob(p,vec2(1843.,559.),vec2(34.,30.),7.,3.,.75)+bob(p,vec2(2136.,437.),vec2(38.,34.),8.,2.,.2);
 float sm=box(p,vec4(775.,38.,905.,98.),12.)+box(p,vec4(1345.,42.,1480.,98.),12.);q.x+=sm*16.*(n(vec2(p.x/40.,p.y/26.+t),8.)-.5);
 float fl=smoothstep(575.,602.,p.y)*box(p,vec4(610.,560.,1640.,760.),20.)*(1.-box(p,vec4(705.,585.,1445.,682.),14.));q+=wet(p,fl);
 c=texture2D(T,q/W).rgb;float gold=goldOf(c),l=dot(c,vec3(.3,.59,.11));
 c+=c*hue(c)*step(p.y,575.)*(.16+.3*S(2.,.25));
 float hoard=box(p,vec4(1680.,95.,1885.,350.),24.);c+=c*hoard*gold*.6*(.4+.6*S(2.,p.y/300.));
 c+=glow(p,vec2(1790.,250.),120.,vec3(1.,.55,.1),.16+.13*S(2.,.1));
 vec2 o=p-vec2(1962.,237.);float a=atan(o.y/1.5,o.x)/P,k=fract(a-t/4.),j=fract(k+.5);float door=box(p,vec4(1620.,12.,2150.,470.),10.);
 c+=(c+vec3(.2,.05,.3))*door*hue(c)*3.*(pow(k,7.)*(1.-smoothstep(.95,1.,k))+pow(j,7.)*(1.-smoothstep(.95,1.,j)));
 c+=vec3(1.,.93,.72)*glitter(p,58.)*min(1.,box(p,vec4(1560.,300.,1960.,478.),8.)+box(p,vec4(1690.,120.,1880.,310.),8.)+box(p,vec4(40.,530.,470.,724.),8.)+box(p,vec4(1640.,500.,2172.,724.),8.));
 vec3 f=vec3(1.,.45,.08);c+=glow(p,vec2(156.,38.),50.,f,.55*fire(0.))+glow(p,vec2(1608.,58.),48.,f,.55*fire(.5));
 c+=glow(p,vec2(604.,92.),60.,vec3(1.,.55,.12),.26+.2*S(2.,.35))+glow(p,vec2(285.,480.),64.,vec3(1.,.6,.15),.2+.18*S(2.,.7));
 float ra=atan(p.y-480.,p.x-285.);float rd=length(p-vec2(285.,480.));c+=vec3(1.,.65,.2)*pow(.5+.5*sin(ra*9.+P*t/8.*2.),6.)*exp(-pow((rd-92.)/38.,2.))*.24;
 vec3 g=vec3(1.,.92,.7),u=vec3(.95,.75,1.);
 c+=g*(wink(p,vec2(349.,440.),44.,3.,.1)+wink(p,vec2(561.,32.),30.,3.,.5)+wink(p,vec2(690.,76.),30.,3.,.8)+wink(p,vec2(1120.,8.),32.,3.,.3)+wink(p,vec2(1968.,160.),28.,2.,.6));
 c+=u*(wink(p,vec2(78.,540.),38.,2.,.0)+wink(p,vec2(252.,562.),32.,3.,.45)+wink(p,vec2(420.,622.),40.,2.,.6)+wink(p,vec2(1815.,640.),42.,2.,.3)+wink(p,vec2(2112.,605.),42.,2.,.8)+wink(p,vec2(1119.,72.),34.,3.,.7)+wink(p,vec2(497.,256.),30.,2.,.15)+wink(p,vec2(640.,42.),24.,3.,.2));
 float ch=box(p,vec4(692.,360.,748.,400.),4.)+box(p,vec4(1476.,360.,1534.,400.),4.);c+=c*ch*1.6*pow(.5+.5*sin(P*(p.x/56.-t)),4.);
 float tg=box(p,vec4(668.,344.,1552.,356.),4.)+box(p,vec4(668.,404.,1552.,416.),4.);float td=fract((p.y<380.?p.x:-p.x)/900.-t/4.);c+=(c+.08)*tg*1.8*exp(-pow((td-.5)/.09,2.));
 c+=vec3(1.,.92,.7)*gold*(shine(p,vec4(570.,460.,1652.,538.),0.,.5,50.)*.85+shine(p,vec4(700.,116.,1562.,228.),0.,.4,44.)*.9+shine(p,vec4(785.,200.,1485.,340.),.08,.46,44.)*.9);
 c+=board(p,c,vec4(505.,440.,1706.,562.),vec2(368.,540.),vec2(1680.,1838.));
 c*=gleam(p,fl);` },
}

// The scene for every other picture. It cannot know what is where, so it goes by colour: nothing is
// bent, so faces and letters keep their shape. K is gold, neon and dark (see look.js), U the main colour.
export const ANY = 'any'
const ANY_SCENE = { size: [2172, 724], body: String.raw`
 // the camera drifts very slowly, always inside the picture
 q=W*.5+(p-W*.5)*(.985-.012*S(1.,0.))+vec2(W.x*.004*S(1.,.25),0.);
 c=texture2D(T,q/W).rgb;float l=dot(c,vec3(.3,.59,.11));
 float hi=max(c.r,max(c.g,c.b)),lo=min(c.r,min(c.g,c.b));
 float gold=smoothstep(.25,.6,c.r-c.b)*smoothstep(0.,.1,c.g-c.b)*smoothstep(.3,.6,l);
 float vivid=smoothstep(.25,.6,hi-lo)*smoothstep(.3,.6,hi)*(1.-gold);
 // bright colours breathe, in a wave from left to right
 c+=c*vivid*K.y*mix(.5,1.,K.z)*(.10+.26*S(2.,-p.x/W.x*.8));
 // a coloured haze drifts through the dark parts
 float haze=n(vec2(p.x/260.+2.*S(1.,.1),p.y/150.+t),8.)*.65+n(vec2(p.x/110.,p.y/80.+t*2.),16.)*.35;
 c+=U*K.z*(1.-smoothstep(.05,.45,l))*smoothstep(.45,.85,haze)*.13;
 // a shine crosses the gold, and a soft light the whole picture
 float x=p.x+(p.y-W.y*.5)*.5;
 float a=(x-mix(-450.,W.x+450.,smoothstep(0.,.55,fract(t/8.))))/60.,b=(x-mix(-450.,W.x+450.,smoothstep(.45,1.,fract(t/8.))))/170.;
 c+=vec3(1.,.92,.7)*gold*K.x*exp(-a*a)*.8;
 c+=(c*.3+.02)*exp(-b*b)*(1.-.5*K.x)*(1.-smoothstep(.7,.95,l));
 // glints on its brightest points
 vec2 i=floor(p/84.);float g=h(i+3.7),j=h(i+9.1),k=h(i+5.3);vec2 s=(i+.25+.5*vec2(g,j))*84.;
 vec3 o=texture2D(T,s/W).rgb;float ol=dot(o,vec3(.3,.59,.11));
 float spot=max(goldOf(o)*K.x,smoothstep(.6,.9,max(ol,max(o.r,o.b)))*K.z);
 c+=mix(vec3(1.),vec3(1.,.9,.65),K.x)*spot*star(p-s,12.)*pow(max(0.,sin(P*(t/8.*(k>.5?2.:1.)+g+j))),18.);
 // sparks rise in front of the darker parts
 c+=embers(p,vec4(-9.,-9.,-8.,-8.))*K.z*(1.-.8*smoothstep(.25,.6,l))*mix(.6,1.,K.x);` }

export const SCENE_NAMES = Object.keys(SCENES)
export const LOOP_SECONDS = 8

const vec = (values) => `vec${values.length}(${values.map((value) => value.toFixed(1)).join(',')})`

// Where every scene reads the picture, after all its bending and before its lights.
export const SAMPLED = 'c=texture2D(T,q/W).rgb;'

export function sceneShader(name) {
  const scene = name === ANY ? ANY_SCENE : SCENES[name]
  if (!scene) return ''
  const common = COMMON.replace('#define P 6.2831853', `#define P 6.2831853\n#define W ${vec(scene.size)}\nuniform vec3 K;uniform vec3 U;`)
  const sparks = scene.keep ? `\n c+=embers(p,${vec(scene.keep)});` : ''
  // E goes from 0 to 1 when the banner starts moving: at 0 it is exactly the still picture under it,
  // so nothing jumps or shows double while one takes over from the other.
  const body = scene.body.replace(SAMPLED, `q=mix(p,q,E);${SAMPLED}still=c;`)
  return `${common}void main(){vec2 p=v*W,q=p;vec3 c,still;\n${body}${sparks}\n c=mix(still,c,E);gl_FragColor=vec4(c,1.);}`
}
