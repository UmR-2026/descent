// 全屏着色器:水柱的光、焦散、海雪、生物发光、最后的星空
const VERT = `attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;

const FRAG = `
precision highp float;
uniform vec2 uRes, uMouse;
uniform float uTime, uFall, uRays, uCaustic, uSnow, uSnowI, uBio, uStar, uVel, uSurface;
uniform vec3 uTop, uBot;

float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec2  h22(vec2 p){float n=h21(p);return vec2(n,h21(p+n+17.3));}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1.,0.)),f.x),mix(h21(i+vec2(0.,1.)),h21(i+vec2(1.,1.)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+vec2(7.1,3.7);a*=.5;}return s;}

vec3 particles(vec2 p){
  vec3 acc=vec3(0.);
  for(int i=0;i<4;i++){
    float z=float(i)/3.;
    float cells=mix(30.,7.,z);
    float par=mix(.14,.9,z);
    vec2 shift=vec2(z*13.1+sin(uTime*.17+z*6.)*.5, -uFall*par*cells + uTime*mix(.35,.8,z) + z*7.7);
    vec2 q=p*cells+shift;
    vec2 id=floor(q), f=fract(q)-.5;
    vec2 r=h22(id+z*31.7);
    float on=step(r.x,mix(.5,.33,z));
    vec2 off=(h22(id+5.3)-.5)*.5;
    float d=length(f-off);
    float rad=mix(.05,.085,z)*(.45+r.y);
    float soft=mix(.03,.1,z*z);
    float k=mix(1.,.5,uStar); rad*=k; soft*=k;
    float a=on*(1.-smoothstep(rad-soft,rad+soft,d));
    a*=mix(1.,.5,z);

    vec2 ppos=(id+.5+off-shift)/cells;
    float dm=length(ppos-uMouse);
    float boost=exp(-dm*dm*46.);
    float hh=h21(id*1.7+z);
    float isBio=step(.58,hh)*(1.-step(.5,z));
    float pulse=.5+.5*sin(uTime*(.5+hh*2.)+hh*40.);

    vec3 bc=mix(vec3(.38,.78,.92),vec3(.82,.5,.85),step(.72,hh));
    bc=mix(bc,vec3(.5,.52,.92),step(.86,hh));
    bc=mix(bc,vec3(.45,.88,.78),step(.95,hh));
    vec3 sc=vec3(.74,.88,1.)*uSnowI;
    vec3 star=mix(vec3(.75,.88,1.),vec3(1.,.88,.68),step(.6,r.y))*(.55+.45*sin(uTime*(1.+hh*3.)+hh*60.));

    vec3 c=sc*uSnow*(1.+boost*1.6)*mix(1.,.5,z);
    c=mix(c,bc*(.25+.6*pulse)*(1.+boost*4.)*(1.+uVel*4.),isBio*uBio);
    c=mix(c,star*(1.4+boost*2.)*mix(1.,.3,z),uStar);
    acc+=c*a;
  }
  return acc;
}

void main(){
  vec2 frag=gl_FragCoord.xy;
  vec2 uv=frag/uRes;
  float asp=uRes.x/uRes.y;
  vec2 p=(frag-.5*uRes)/uRes.y;

  vec3 col=mix(uBot,uTop,pow(uv.y,1.15));
  float m=fbm(p*1.6+vec2(uTime*.012,uFall*.06));
  col*=.86+.3*m;

  // 光柱
  vec2 q=vec2((uv.x-.3-uMouse.x*.06)*asp,uv.y-1.3);
  float ang=atan(q.x,-q.y);
  float rn=vn(vec2(ang*9.+uTime*.05,1.7))*.6+vn(vec2(ang*23.-uTime*.07,4.1))*.4;
  float rays=smoothstep(.38,.85,rn)*pow(clamp(uv.y,0.,1.),1.3);
  col+=rays*uRays*vec3(.55,.9,1.)*(.18+.2*uTop.b);

  // 焦散
  if(uCaustic>.001){
    vec2 cp=mod(p*2.6+vec2(uTime*.02,0.),6.28318)-250.;
    vec2 i=cp;float c=0.;
    for(int n=0;n<4;n++){
      float t=uTime*.32*(1.-(3.5/float(n+1)));
      i=cp+vec2(cos(t-i.x)+sin(t+i.y),sin(t-i.y)+cos(t+i.x));
      c+=1./length(vec2(cp.x/(sin(i.x+t)/.006),cp.y/(cos(i.y+t)/.006)));
    }
    c/=4.;c=1.17-pow(c,1.4);
    float cv=min(pow(abs(c),9.),2.);
    col+=cv*uCaustic*vec3(.75,1.,.98)*(.25+.75*uv.y)*.34;
  }

  // 水面:头顶那一层晃动的白
  if(uSurface>.001){
    float rip=vn(vec2(p.x*6.+uTime*.3,uTime*.2))*.5+vn(vec2(p.x*15.-uTime*.5,uTime*.35))*.25;
    float edge=.84+rip*.05-uSurface*.0;
    float s=smoothstep(edge-.12,edge+.14,uv.y);
    col=mix(col,vec3(1.,1.,.97),s*uSurface*.9);
    col+=vec3(.9,1.,1.)*pow(max(0.,1.-abs(uv.y-edge-.04)*7.),3.)*uSurface*.25;
  }

  // 提灯
  vec2 dp=p-uMouse;
  col+=vec3(.05,.17,.26)*exp(-dot(dp,dp)*16.)*uBio*(1.-uStar*.8)*.7;

  // 银河
  if(uStar>.001){
    vec2 sp=p+uMouse*.03;
    vec2 rp=mat2(.82,.57,-.57,.82)*sp;
    float band=exp(-pow((rp.y+.07*sin(rp.x*2.4+.6))*3.1,2.));
    float dust=fbm(sp*4.2+vec2(0.,uTime*.006));
    float lane=smoothstep(.52,.78,fbm(sp*8.+3.));
    vec3 mw=mix(vec3(.18,.26,.62),vec3(.95,.62,.5),band*dust*1.2);
    col+=mw*band*(.25+1.1*dust)*(1.-lane*.7)*uStar*.55;
  }

  col+=particles(p+uMouse*vec2(.012,.01)*uStar);

  col*=1.-.38*smoothstep(.35,1.15,length(p*vec2(.85,1.1)));
  col+=(h21(frag+fract(uTime)*91.)-.5)*(2.2/255.);
  gl_FragColor=vec4(col,1.);
}`;

export class Water {
  constructor(canvas) {
    this.c = canvas;
    const gl = this.gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.ok = !!gl;
    if (!gl) return;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); return o; };
    const pr = this.pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(pr);
    gl.useProgram(pr);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    for (const n of ['uRes','uMouse','uTime','uFall','uRays','uCaustic','uSnow','uSnowI','uBio','uStar','uVel','uSurface','uTop','uBot'])
      this.u[n] = gl.getUniformLocation(pr, n);
    this.scale = Math.min(window.devicePixelRatio || 1, 1.5);
    this.ft = 16; // 平均帧时间
    this.resize();
  }
  resize() {
    if (!this.ok) return;
    const w = Math.max(2, Math.floor(innerWidth * this.scale));
    const h = Math.max(2, Math.floor(innerHeight * this.scale));
    this.c.width = w; this.c.height = h;
    this.gl.viewport(0, 0, w, h);
  }
  // 自适应画质:帧太慢就降分辨率
  adapt(dt) {
    this.ft = this.ft * .95 + dt * .05;
    if (this._cool > 0) { this._cool--; return; }
    if (this.ft > 26 && this.scale > .6) { this.scale = Math.max(.6, this.scale - .15); this.resize(); this._cool = 90; }
  }
  draw(s) {
    if (!this.ok) return;
    const { gl, u } = this;
    gl.uniform2f(u.uRes, this.c.width, this.c.height);
    gl.uniform2f(u.uMouse, s.mx, s.my);
    gl.uniform1f(u.uTime, s.time);
    gl.uniform1f(u.uFall, s.fall);
    gl.uniform1f(u.uRays, s.rays);
    gl.uniform1f(u.uCaustic, s.caustic);
    gl.uniform1f(u.uSnow, s.snow);
    gl.uniform1f(u.uSnowI, s.snowI);
    gl.uniform1f(u.uBio, s.bio);
    gl.uniform1f(u.uStar, s.star);
    gl.uniform1f(u.uVel, s.vel);
    gl.uniform1f(u.uSurface, s.surface);
    gl.uniform3fv(u.uTop, s.top);
    gl.uniform3fv(u.uBot, s.bot);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
