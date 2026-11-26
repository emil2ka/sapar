/**
 * Liquid glass on WebGL2. Every piece of glass is a lens over the scene: light bends at its rounded edge
 * (Snell's law, n = 1.5, convex squircle profile), the middle is frosted, the rim catches light from one
 * side, and the surface faintly mirrors the sky above it. Two passes: panes over the scene, then the
 * small controls over the panes. Pure drawing: what to draw comes from `glass-root.tsx`.
 */

export const MAX_GLASS = 12;

/** One piece of glass in CSS pixels of the viewport. Arrays are [x, y, z, w] packs read by the shader. */
export type GlassShape = {
  box: readonly [number, number, number, number];
  /** Corner radius, width of the bent rim, depth of the lens, frost in the middle (0 clear, 3 milky). */
  par: readonly [number, number, number, number];
  /** Colour laid over the glass and how strongly. */
  tint: readonly [number, number, number, number];
  /** Saturation, luminance, share of the tint left at the rim, how much sky the glass mirrors. */
  look: readonly [number, number, number, number];
  /** Shadow strength, its drop, its spread, blur at the rim. */
  more: readonly [number, number, number, number];
  /** Colour filter of the glass itself, and the strength of the mirrored sky. */
  mul: readonly [number, number, number, number];
};

/** How the scene image covers the canvas: top-aligned "cover", like the <img> under it. */
export type Cover = { x: number; y: number; width: number; height: number };

const VERT = `#version 300 es
in vec2 a; out vec2 v; void main(){ v=a*.5+.5; gl_Position=vec4(a,0.,1.); }`;

const COVER = `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D uT; uniform vec2 uR; uniform vec4 uC; uniform vec3 uG;
void main(){
  vec2 p=vec2(v.x,1.-v.y)*uR; vec2 t=(p-uC.xy)/uC.zw;
  o=(t.x<0.||t.y<0.||t.x>1.||t.y>1.)?vec4(uG,1.):texture(uT,t);
}`;

const BLUR = `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D uT; uniform vec2 uD;
void main(){ vec3 c=vec3(0.); float w=0.; for(int i=-12;i<=12;i++){ float k=exp(-float(i*i)/46.); c+=texture(uT,clamp(v+uD*float(i),.001,.999)).rgb*k; w+=k; } o=vec4(c/w,1.); }`;

const GLASS = `#version 300 es
precision highp float;
#define N ${MAX_GLASS}
in vec2 v; out vec4 o;
uniform sampler2D uS,uA,uB,uC; uniform vec2 uR; uniform int uN; uniform vec3 uTouch; uniform vec2 uLight;
uniform vec4 uBox[N]; uniform vec4 uPar[N]; uniform vec4 uTint[N]; uniform vec4 uLook[N]; uniform vec4 uMore[N]; uniform vec4 uMul[N];
vec3 pick(vec2 p,float b){
  vec2 t=clamp(p/uR,.001,.999); t.y=1.-t.y;
  if(b<1.) return mix(texture(uS,t).rgb,texture(uA,t).rgb,b);
  if(b<2.) return mix(texture(uA,t).rgb,texture(uB,t).rgb,b-1.);
  return mix(texture(uB,t).rgb,texture(uC,t).rgb,min(b-2.,1.));
}
float sdf(vec2 p,vec4 b,float r){
  vec2 q=abs(p-b.xy-b.zw*.5)-b.zw*.5+r; float m=min(max(q.x,q.y),0.); q=max(q,0.);
  float n=r<min(b.z,b.w)*.49?2.45:2.; return m+pow(pow(q.x,n)+pow(q.y,n)+1e-6,1./n)-r;
}
vec3 look(vec3 c,float sat,float lum){ float y=dot(c,vec3(.2126,.7152,.0722)); return max(mix(vec3(y),c,sat),0.)*lum; }
void main(){
  vec2 p=vec2(v.x,1.-v.y)*uR; vec3 c=pick(p,0.);
  for(int i=0;i<N;i++){
    if(i>=uN) break;
    vec4 b=uBox[i]; float r=uPar[i].x,bez=max(uPar[i].y,1.),dep=uPar[i].z,blur=uPar[i].w;
    float sh=uMore[i].x; float ds=sdf(p-vec2(0.,uMore[i].y),b,r);
    if(sh>0.){ float k=max(ds,0.); c*=1.-sh*exp(-k*k/(uMore[i].z*uMore[i].z)); }
    float d=sdf(p,b,r); if(d>1.) continue;
    float e=.5; vec2 n=normalize(vec2(sdf(p+vec2(e,0.),b,r)-sdf(p-vec2(e,0.),b,r),sdf(p+vec2(0.,e),b,r)-sdf(p-vec2(0.,e),b,r))+1e-6);
    float t=clamp(-d/bez,.004,1.); float u=1.-t; float h4=1.-u*u*u*u; float h=pow(h4,.25); float slope=u*u*u/pow(h4,.75)*dep/bez;
    float ti=atan(slope), tr=asin(sin(ti)/1.5); float disp=min((h*dep+dep*.6)*tan(ti-tr),bez*2.4);
    float soft=uLook[i].w; float body=smoothstep(.04,.62,t);
    float bl=mix(uMore[i].w,blur,body); float ca=.022*(1.-body);
    vec3 g=vec3(pick(p-n*disp*(1.-ca),bl).r,pick(p-n*disp,bl).g,pick(p-n*disp*(1.+ca),bl).b);
    g=look(g,uLook[i].x,mix(1.,uLook[i].y,mix(.7,1.,body)));
    g*=mix(vec3(1.),uMul[i].rgb,mix(.35,1.,body));
    g=mix(g,uTint[i].rgb,uTint[i].a*mix(uLook[i].z,1.,body));
    // Text lies on the middle of the glass: keep it in a readable band whatever shines behind, darker
    // under white text, lighter under dark text, as Apple's regular glass adapts to its content.
    // Only panes and bars (a tint of their own); clear buttons and solid colours are left as they are.
    float tl=dot(uTint[i].rgb,vec3(.2126,.7152,.0722)); float gl=dot(g,vec3(.2126,.7152,.0722));
    float keep=(uTint[i].a>=.2&&uTint[i].a<.9)?body*.85:0.;
    if(tl<.5){ g*=mix(1.,min(1.,.22/max(gl,.001)),keep); }
    else { g+=vec3(max(0.,.8-gl))*keep; }
    vec2 q=(p-b.xy)/b.zw; float nz=1./sqrt(1.+slope*slope); float fr=pow(1.-nz,2.4);
    vec3 sky=pick(vec2(p.x,mix(b.y-40.,b.y-330.,q.y)),2.8); vec3 near=pick(p+n*34.,2.2);
    g+=sky*uMul[i].a*soft*body*(1.-.45*q.y)+near*fr*.42*soft;
    g*=1.+.05*soft*(1.-2.*q.y)*body;
    float s=dot(n,uLight); float al=clamp((q.x*b.z+q.y*b.w)/(b.z+b.w),0.,1.);
    float sp=pow(max(s,0.),2.2)*mix(1.,.22,smoothstep(0.,.75,al))+.85*pow(max(-s,0.),2.6)*mix(.16,1.,smoothstep(.3,1.,al));
    float line=smoothstep(-1.5,-.7,d)*(1.-smoothstep(-.3,.4,d)); float glow=exp(d/4.2);
    g+=line*(.1+1.05*sp)+glow*sp*.34*mix(.35,1.,soft);
    g-=soft*exp(-pow((d+3.4)/1.8,2.))*.06*(1.-sp);
    vec2 tp=p-uTouch.xy; g+=uTouch.z*(.2*exp(-dot(tp,tp)/5200.)+line*.8*exp(-dot(tp,tp)/16000.));
    c=mix(c,g,smoothstep(.55,-.55,d));
  }
  c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;
  o=vec4(c,1.);
}`;

type Program = WebGLProgram & { u: (name: string) => WebGLUniformLocation | null };
type Target = { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number };
type Level = { px: number; a: Target; b: Target };

/** Blur radii of the three frost levels, CSS pixels. */
const LEVELS = [2.4, 8, 26] as const;

export class LiquidEngine {
  readonly gl: WebGL2RenderingContext;
  private readonly cover: Program;
  private readonly blur: Program;
  private readonly glass: Program;
  private readonly raw: WebGLTexture;
  private scene!: Target;
  private panes!: Target;
  private sceneBlur: Level[] = [];
  private paneBlur: Level[] = [];
  private width = 0;
  private height = 0;
  private image: TexImageSource | null = null;

  /** Throws when WebGL2 is missing; the caller falls back to CSS glass. */
  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: "low-power" });
    if (!gl) throw new Error("webgl2 unavailable");
    this.gl = gl;
    this.cover = this.program(COVER);
    this.blur = this.program(BLUR);
    this.glass = this.program(GLASS);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.raw = this.texture();
  }

  /** Canvas size in CSS pixels and the device pixel ratio to draw at. */
  resize(width: number, height: number, dpr: number): void {
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    if (w === this.canvas.width && h === this.canvas.height && width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.canvas.width = w;
    this.canvas.height = h;
    this.dispose();
    this.scene = this.target(w, h);
    this.panes = this.target(w, h);
    this.sceneBlur = this.pyramid(width, height);
    this.paneBlur = this.pyramid(width, height);
  }

  setImage(image: TexImageSource): void {
    const gl = this.gl;
    this.image = image;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.raw);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  }

  /** Lays the scene out (it moves when the page scrolls) and blurs it for the frost. */
  placeScene(cover: Cover, ground: readonly [number, number, number]): void {
    if (!this.image) return;
    this.pass(this.cover, this.scene, (p) => {
      this.bind(p, "uT", this.raw, 0);
      this.gl.uniform2f(p.u("uR"), this.width, this.height);
      this.gl.uniform4f(p.u("uC"), cover.x, cover.y, cover.width, cover.height);
      this.gl.uniform3f(p.u("uG"), ground[0], ground[1], ground[2]);
    });
    this.build(this.sceneBlur, this.scene.t);
  }

  draw(panes: readonly GlassShape[], controls: readonly GlassShape[], light: readonly [number, number], touch: readonly [number, number, number]): void {
    this.layer(panes.slice(0, MAX_GLASS), this.scene.t, this.sceneBlur, this.panes, light, touch);
    if (controls.length > 0) this.build(this.paneBlur, this.panes.t);
    this.layer(controls.slice(0, MAX_GLASS), this.panes.t, this.paneBlur, null, light, touch);
  }

  private program(fragment: string): Program {
    const gl = this.gl;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERT],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("shader");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, "a");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "link");
    const cache = new Map<string, WebGLUniformLocation | null>();
    return Object.assign(program, {
      u: (name: string) => {
        if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name));
        return cache.get(name) ?? null;
      },
    });
  }

  private texture(): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private target(w: number, h: number): Target {
    const gl = this.gl;
    const t = this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w, h };
  }

  /** Blur levels at a fraction of the CSS size: frost does not need the full resolution. */
  private pyramid(width: number, height: number): Level[] {
    return LEVELS.map((px, i) => {
      const k = [1, 2 / 3, 1 / 3][i];
      const w = Math.max(1, Math.round(width * k));
      const h = Math.max(1, Math.round(height * k));
      return { px, a: this.target(w, h), b: this.target(w, h) };
    });
  }

  private dispose(): void {
    const gl = this.gl;
    const all = [this.scene, this.panes, ...this.sceneBlur.flatMap((l) => [l.a, l.b]), ...this.paneBlur.flatMap((l) => [l.a, l.b])];
    for (const target of all) {
      if (!target) continue;
      gl.deleteTexture(target.t);
      gl.deleteFramebuffer(target.f);
    }
  }

  private bind(p: Program, name: string, texture: WebGLTexture, unit: number): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(p.u(name), unit);
  }

  private pass(p: Program, target: Target | null, set: (p: Program) => void): void {
    const gl = this.gl;
    gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.f : null);
    gl.viewport(0, 0, target ? target.w : this.canvas.width, target ? target.h : this.canvas.height);
    set(p);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private build(levels: readonly Level[], source: WebGLTexture): void {
    let from = source;
    for (const level of levels) {
      const step = level.px / 4.8;
      this.pass(this.blur, level.a, (p) => {
        this.bind(p, "uT", from, 0);
        this.gl.uniform2f(p.u("uD"), step / this.width, 0);
      });
      this.pass(this.blur, level.b, (p) => {
        this.bind(p, "uT", level.a.t, 0);
        this.gl.uniform2f(p.u("uD"), 0, step / this.height);
      });
      from = level.b.t;
    }
  }

  private layer(
    list: readonly GlassShape[],
    source: WebGLTexture,
    levels: readonly Level[],
    target: Target | null,
    light: readonly [number, number],
    touch: readonly [number, number, number],
  ): void {
    const gl = this.gl;
    this.pass(this.glass, target, (p) => {
      this.bind(p, "uS", source, 0);
      this.bind(p, "uA", levels[0].b.t, 1);
      this.bind(p, "uB", levels[1].b.t, 2);
      this.bind(p, "uC", levels[2].b.t, 3);
      gl.uniform2f(p.u("uR"), this.width, this.height);
      gl.uniform1i(p.u("uN"), list.length);
      gl.uniform3f(p.u("uTouch"), touch[0], touch[1], touch[2]);
      gl.uniform2f(p.u("uLight"), light[0], light[1]);
      const keys = [
        ["uBox", "box"],
        ["uPar", "par"],
        ["uTint", "tint"],
        ["uLook", "look"],
        ["uMore", "more"],
        ["uMul", "mul"],
      ] as const;
      for (const [name, key] of keys) {
        const data = new Float32Array(MAX_GLASS * 4);
        list.forEach((shape, i) => data.set(shape[key], i * 4));
        gl.uniform4fv(p.u(name), data);
      }
    });
  }
}
