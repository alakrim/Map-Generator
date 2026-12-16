// Atmosphere uses the same eight-float instance layout as opaque ink.
// A single immutable strip serves every placement of a given material.
// Hosts supply world-space anchors, scale, two style parameters, opacity
// and a stable phase in [0,1). Nothing here advances the simulation.
export const airKinds = Object.freeze({ curl: 6, steam: 7, leaf: 8, glow: 9, ripple: 10 });

function airStrip(steps, bands, vertex) {
  const mesh = [];
  for (let band = 0; band < bands; band++) {
    for (let i = 0; i < steps; i++) {
      const pair = n => [-1, 1].map(side => vertex(n / steps, side, band));
      const [a, b] = pair(i), [c, d] = pair(i + 1);
      mesh.push(...a, ...b, ...c, ...c, ...b, ...d);
    }
  }
  return new Float32Array(mesh);
}

// The pen first drags low, then lifts through a narrowing spiral. A
// shorter filament splits off the belly of the stroke. Evaluate once
// in the wind's coordinate system so no trigonometry is needed per frame.
function brushSpine(t, band) {
  if (band) {
    const [x,y] = brushSpine(.068 + .47*t, 0);
    return [x, y - .035 - .052*Math.sin(Math.PI*t)];
  }
  if (t <= .57) {
    const s = t/.57;
    return [-.55+.81*s, .104*Math.sin(s*Math.PI*2)*(1-s)+.048*(s-1)];
  }
  const u = (t-.57)/.43, angle = 6.94*u, r = .156*(1-.83*u);
  return [.26+r*Math.sin(angle), .156-r*Math.cos(angle)];
}

function strokeVertex(t, side, band) {
  const [x,y] = brushSpine(t, band);
  const a = brushSpine(Math.max(0,t-.004), band), b = brushSpine(Math.min(1,t+.004), band);
  const dx = b[0]-a[0], dy = b[1]-a[1];
  const pressure = Math.sin(Math.PI*t)**.68 * (.9+.29*Math.sin(t*12-.6));
  const w = side * pressure * (band ? .012 : .019) / Math.hypot(dx,dy);
  return [x-w*dy, y+w*dx, t, side, band, pressure];
}

const airParameter = (t, side, band) => [t, side, band, 0, 0, 0];
export const airMeshes = Object.freeze({
  curl: airStrip(48, 2, strokeVertex),
  steam: airStrip(18, 2, airParameter),
  leaf: airStrip(1, 3, airParameter),
  glow: airStrip(1, 1, airParameter),
  ripple: airStrip(1, 1, airParameter),
});

export const AIR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 local;
layout(location=1) in vec3 pen;
layout(location=2) in vec4 root;
layout(location=3) in vec4 traits;
uniform mat4 vp;
uniform vec4 season;
uniform vec2 wind;
uniform float time;
uniform float night;
uniform highp int kind;
out vec2 uv;
out vec4 colour;
void main(){
  vec3 right=normalize(vec3(vp[0][0],vp[1][0],vp[2][0]));
  vec3 up=normalize(vec3(vp[0][1],vp[1][1],vp[2][1]));
  vec2 down=wind/max(.0001,length(wind));
  vec2 across=vec2(-down.y,down.x);
  float seed=traits.w;
  float t=local.x, edge=local.y, band=local.z;
  vec3 p=root.xyz;
  uv=vec2(2.*t-1.,edge);
  float alpha=traits.z;
  vec3 tint=mix(vec3(1.,.959,.82),vec3(.62,.85,.96),night);
  if(kind==6){
    // Draw from tail to tip. Erase in the same direction as the moving
    // pen. Alternate the direction of the curl across different gusts.
    float age=fract(time/11.2+seed)*4.0;
    float s=local.z;
    float head=age*1.94-.065*pen.y;
    float trail=(age-.45)*2.1;
    alpha*=(1.-smoothstep(head-.18,head,s))*smoothstep(trail,trail+.26,s);
    alpha*=1.-.36*pen.y;
    float shift=(age-.54)*1.27;
    float sweep=local.y*traits.x+sin(5.*age+s*4.+seed*8.)*.034;
    p.xz+=root.w*(down*(local.x+shift)+across*sweep);
    p.y+=root.w*(.048*sin(s*4.+age*2.)+.075*s);
    uv=vec2(s,pen.x);
  } else if(kind==7){
    // A continuous column sampled at progressively older emission times.
    // The feathered edges billow independently of the pinned chimney lip.
    float phase=time*(1.72+seed*.57)-t*7.8+seed*22.;
    float wave=sin(phase)+.42*sin(phase*1.7+band*2.7);
    float billow=.77+.21*cos(phase*1.43)+.11*sin(t*16.-time*2.1);
    float radius=(.057+.175*t)*billow*(1.-.55*band);
    p.y+=root.w*t*(.81+.17*seed+.07*band);
    p.xz+=root.w*(wind*(.11*t+t*t*(1.04+.26*seed))+
                 across*t*(.083*wave+.069*band));
    p+=right*root.w*(edge*radius+(.075+.078*band)*wave*t);
    p+=up*root.w*edge*radius*.36;
    alpha*=(.73+.27*cos(phase))*(1.-smoothstep(.24,1.,t))*(1.-.27*band);
    alpha*=.76+.24*season.w;
    tint=mix(vec3(.99,.961,.857),vec3(.57,.71,.83),night);
    uv=vec2(t,edge);
  } else if(kind==8){
    float age=fract(time*(.225+.053*seed)+seed+band*.337);
    float wave=age*6.283+seed*19.+band*2.7;
    float spin=time*3.4+seed*22.+band*4.;
    vec2 leaf=mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*vec2(uv.x,uv.y*.57);
    float radius=.063+.029*sin(wave*3.);
    p+=root.w*radius*(right*leaf.x+up*leaf.y);
    p.xz+=root.w*(wind*(age*1.84+.13*sin(wave))+.29*across*sin(wave*1.62));
    p.y+=root.w*(.89-.83*age+.06*cos(wave*2.));
    alpha*=smoothstep(.02,.17,age)*(1.-smoothstep(.72,.99,age))*max(season.x,season.z);
    tint=mix(vec3(1.,.76,.71),mix(vec3(.985,.49,.11),vec3(.72,.16,.049),seed),season.z);
    tint*=1.-.47*night;
  } else if(kind==9){
    p+=root.w*(right*uv.x+up*uv.y);
    tint=vec3(1.,.51,.17);
    alpha*=night*(.91+.06*sin(time*2.8+seed*9.)+.03*sin(time*5.7+seed*16.));
  } else {
    float age=fract(time*.128+seed);
    p.xz+=uv*root.w*(.17+.86*age)+wind*root.w*.28*age;
    alpha*=smoothstep(.02,.23,age)*(1.-smoothstep(.56,.99,age));
  }
  gl_Position=vp*vec4(p,1.);
  colour=vec4(tint,alpha);
}`;

export const AIR_FS = `#version 300 es
precision highp float;
in vec2 uv;
in vec4 colour;
uniform highp int kind;
out vec4 color;
void main(){
  float ink=1.;
  if(kind==6){
    float fibre=.92+.08*sin(uv.x*96.+uv.y*8.);
    ink=(1.-smoothstep(.28,1.,abs(uv.y)))*fibre;
  } else if(kind==7){
    float d=1.-uv.y*uv.y;
    ink=d*d*smoothstep(.0,.08,uv.x);
  } else if(kind==8){
    ink=1.-smoothstep(.64,1.,abs(uv.x)+.64*abs(uv.y));
  } else if(kind==9){
    float glow=max(0.,1.-length(uv));
    ink=glow*glow;
  } else {
    float r=length(uv);
    float width=clamp(fwidth(r),.025,.18);
    float ring=min(abs(r-.84),abs(r-.55)*1.6);
    ink=(1.-smoothstep(0.,width,ring))*smoothstep(.025,.56,abs(uv.x-.43*uv.y));
  }
  color=vec4(colour.rgb,colour.a*ink);
}`;
