/* Institutional EA cinematic 3D landing hero.
 * Native WebGL2: procedural geometry/materials, instanced chart data, shadow map,
 * emissive lighting, depth-of-field post pass and scroll-linked camera motion.
 * The existing MP4 remains the automatic fallback when WebGL2 is unavailable.
 */
(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") return;

  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
  if (reduced && reduced.matches) return;

  var vertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 iOffset;
layout(location=3) in vec3 iScale;
layout(location=4) in vec4 iColor;
layout(location=5) in float iGlow;
uniform mat4 uViewProjection;
uniform mat4 uLightViewProjection;
uniform float uTime;
out vec3 vNormal;
out vec3 vWorld;
out vec4 vColor;
out vec4 vShadow;
out float vDepth;
out float vGlow;
void main() {
  vec3 p = aPosition * iScale;
  float pulse = 1.0 + 0.012 * sin(uTime * 1.25 + iOffset.x * 2.0);
  p.xy *= pulse;
  vec3 world = p + iOffset;
  vec4 viewPos = uViewProjection * vec4(world, 1.0);
  gl_Position = viewPos;
  vDepth = abs(viewPos.w);
  vWorld = world;
  vNormal = normalize(aNormal / max(iScale, vec3(0.001)));
  vColor = iColor;
  vGlow = iGlow;
  vShadow = uLightViewProjection * vec4(world, 1.0);
}`;
  var fragment = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vWorld;
in vec4 vColor;
in vec4 vShadow;
in float vDepth;
in float vGlow;
uniform sampler2D uShadow;
uniform float uTime;
out vec4 outColor;
float shadowFactor() {
  vec3 q = vShadow.xyz / max(vShadow.w, 0.001);
  q = q * 0.5 + 0.5;
  if (q.z > 1.0 || q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return 1.0;
  vec2 texel = 1.0 / vec2(textureSize(uShadow, 0));
  float lit = 0.0;
  for (int x=-1; x<=1; x++) for (int y=-1; y<=1; y++) {
    float z = texture(uShadow, q.xy + vec2(float(x),float(y))*texel).r;
    lit += (q.z - 0.0035 <= z) ? 1.0 : 0.38;
  }
  return lit / 9.0;
}
void main() {
  vec3 n = normalize(vNormal);
  vec3 lightDir = normalize(vec3(-0.42, 0.78, 0.56));
  vec3 viewDir = normalize(vec3(0.0, 0.1, 1.0));
  vec3 halfDir = normalize(lightDir + viewDir);
  float ndl = max(dot(n, lightDir), 0.0);
  float ndv = max(dot(n, viewDir), 0.001);
  float ndh = max(dot(n, halfDir), 0.0);
  float vdh = max(dot(viewDir, halfDir), 0.0);
  float roughness = 0.34;
  float metallic = 0.38;
  float alpha = roughness * roughness;
  float alpha2 = alpha * alpha;
  float denom = ndh * ndh * (alpha2 - 1.0) + 1.0;
  float distribution = alpha2 / max(3.14159265 * denom * denom, 0.001);
  float k = (roughness + 1.0) * (roughness + 1.0) / 8.0;
  float geometryV = ndv / (ndv * (1.0 - k) + k);
  float geometryL = ndl / (ndl * (1.0 - k) + k);
  vec3 f0 = mix(vec3(0.04), vColor.rgb, metallic);
  vec3 fresnel = f0 + (1.0 - f0) * pow(1.0 - vdh, 5.0);
  vec3 specular = distribution * geometryV * geometryL * fresnel / max(4.0 * ndv * max(ndl,0.001), 0.001);
  float shadow = shadowFactor();
  vec2 gridUv = vWorld.xy * 0.42;
  vec2 grid = abs(fract(gridUv) - 0.5);
  float lines = 1.0 - smoothstep(0.475, 0.495, max(grid.x, grid.y));
  float grain = fract(sin(dot(floor(vWorld.xy*19.0), vec2(12.9898,78.233))) * 43758.5453);
  vec3 diffuse = (1.0 - fresnel) * (1.0 - metallic) * vColor.rgb / 3.14159265 * ndl * shadow;
  vec3 ambient = vColor.rgb * 0.12;
  vec3 procedural = vColor.rgb * lines * (0.08 + grain * 0.05);
  vec3 emission = vColor.rgb * vGlow * (0.72 + 0.28*sin(uTime*1.7 + vWorld.y*2.0));
  color = color / (color + vec3(1.0));
  color = pow(color, vec3(0.92));
  outColor = vec4(color, vColor.a);
}`;
  var depthVertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=2) in vec3 iOffset;
layout(location=3) in vec3 iScale;
uniform mat4 uLightViewProjection;
void main(){ gl_Position=uLightViewProjection*vec4(aPosition*iScale+iOffset,1.0); }`;
  var depthFragment = `#version 300 es
precision highp float;
void main(){}`;
  var postVertex = `#version 300 es
precision highp float;
out vec2 vUv;
void main(){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  vUv=p*0.5;
  gl_Position=vec4(p*2.0-1.0,0.0,1.0);
}`;
  var postFragment = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uDepth;
uniform vec2 uTexel;
out vec4 outColor;
void main(){
  float rawDepth=texture(uDepth,vUv).r;
  float z=rawDepth*2.0-1.0;
  float linearDepth=(2.0*0.1*30.0)/(30.0+0.1-z*(30.0-0.1))/30.0;
  float blur=smoothstep(0.18,0.55,linearDepth)*1.35;
  vec3 c=texture(uScene,vUv).rgb*0.32;
  c+=texture(uScene,vUv+uTexel*vec2( blur,0.0)).rgb*0.12;
  c+=texture(uScene,vUv-uTexel*vec2( blur,0.0)).rgb*0.12;
  c+=texture(uScene,vUv+uTexel*vec2(0.0, blur)).rgb*0.12;
  c+=texture(uScene,vUv-uTexel*vec2(0.0, blur)).rgb*0.12;
  c+=texture(uScene,vUv+uTexel*vec2( blur, blur)).rgb*0.05;
  c+=texture(uScene,vUv-uTexel*vec2( blur, blur)).rgb*0.05;
  c+=texture(uScene,vUv+uTexel*vec2(-blur, blur)).rgb*0.05;
  c+=texture(uScene,vUv+uTexel*vec2( blur,-blur)).rgb*0.05;
  outColor=vec4(c,1.0);
}`;

  function shader(gl, type, source) {
    var s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "Shader compile failed");
    return s;
  }
  function program(gl, vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "Program link failed");
    return p;
  }
  function perspective(fov, aspect, near, far) {
    var f=1/Math.tan(fov/2), nf=1/(near-far);
    return new Float32Array([f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)*nf,-1, 0,0,2*far*near*nf,0]);
  }
  function lookAt(eye, center, up) {
    var z=norm(sub(eye,center)), x=norm(cross(up,z)), y=cross(z,x);
    return new Float32Array([x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1]);
  }
  function multiply(a,b) {
    var o=new Float32Array(16);
    for(var c=0;c<4;c++) for(var r=0;r<4;r++) o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];
    return o;
  }
  function sub(a,b){return [a[0]-b[0],a[1]-b[1],a[2]-b[2]];}
  function dot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
  function cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
  function norm(a){var l=Math.hypot(a[0],a[1],a[2])||1;return [a[0]/l,a[1]/l,a[2]/l];}

  function createScene(canvas, media) {
    var gl=canvas.getContext("webgl2",{alpha:true,antialias:true,powerPreference:"high-performance"});
    if(!gl) return false;
    try {
      var main=program(gl,vertex,fragment), depth=program(gl,depthVertex,depthFragment), post=program(gl,postVertex,postFragment);
      var positions=[], normals=[];
      var faces=[
        [[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1],[0,0,1]],
        [[1,-1,-1],[-1,-1,-1],[-1,1,-1],[1,1,-1],[0,0,-1]],
        [[-1,1,1],[1,1,1],[1,1,-1],[-1,1,-1],[0,1,0]],
        [[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1],[0,-1,0]],
        [[1,-1,1],[1,-1,-1],[1,1,-1],[1,1,1],[1,0,0]],
        [[-1,-1,-1],[-1,-1,1],[-1,1,1],[-1,1,-1],[-1,0,0]]
      ];
      faces.forEach(function(f){var v=f.slice(0,4),n=f[4],tri=[v[0],v[1],v[2],v[0],v[2],v[3]];tri.forEach(function(p){positions.push(p[0],p[1],p[2]);normals.push(n[0],n[1],n[2]);});});
      var vao=gl.createVertexArray();gl.bindVertexArray(vao);
      function buffer(location,data,size,divisor){
        var b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
        gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,size,gl.FLOAT,false,0,0);gl.vertexAttribDivisor(location,divisor||0);
      }
      buffer(0,positions,3,0);buffer(1,normals,3,0);
      var instances=[];
      function add(x,y,z,sx,sy,sz,color,glow){instances.push({offset:[x,y,z],scale:[sx,sy,sz],color:color,glow:glow||0});}
      // Three floating glass data panels, a horizon platform and an array of market candles.
      add(-2.15,0.42,-0.85,1.12,0.78,0.075,[0.06,0.32,0.38,0.96],0.12);
      add(0,0.58,-1.05,1.16,0.78,0.075,[0.08,0.19,0.29,0.98],0.1);
      add(2.15,0.42,-0.85,1.12,0.78,0.075,[0.06,0.29,0.34,0.96],0.12);
      add(0,-1.12,-0.45,3.55,0.09,0.68,[0.12,0.2,0.28,0.96],0.06);
      for(var i=0;i<30;i++){
        var x=-2.72+i*0.188, h=0.22+((Math.sin(i*1.73)+1)*0.5)*0.86;
        var up=(i%4!==0), col=up?[0.12,0.88,0.68,1]:[0.96,0.32,0.42,1];
        add(x,-0.62+h*0.45,-0.2,0.047,h*0.42,0.045,col,0.72);
        add(x,-0.62+h*0.45,-0.2,0.012,h*0.64,0.012,col,0.42);
      }
      // Instanced fine luminous signal columns and floating data points.
      for(var j=0;j<24;j++){
        var px=-2.5+(j%12)*0.45, py=-0.9+Math.floor(j/12)*0.28;
        add(px,py,-0.04,0.018,0.018,0.018,[0.24,0.78,1,1],1.25);
      }
      var offsets=[],scales=[],colors=[],glows=[];
      instances.forEach(function(o){offsets.push.apply(offsets,o.offset);scales.push.apply(scales,o.scale);colors.push.apply(colors,o.color);glows.push(o.glow);});
      buffer(2,offsets,3,1);buffer(3,scales,3,1);buffer(4,colors,4,1);buffer(5,glows,1,1);
      gl.bindVertexArray(null);

      var shadowSize=1024, shadowTex=gl.createTexture(), shadowFbo=gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D,shadowTex);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,shadowSize,shadowSize,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER,shadowFbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,shadowTex,0);
      gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw new Error("Shadow framebuffer unavailable");

      var sceneTex=gl.createTexture(),sceneDepth=gl.createTexture(),sceneFbo=gl.createFramebuffer();
      function resizeTarget(){
        var w=Math.max(1,Math.min(1600,Math.floor(canvas.clientWidth*(window.devicePixelRatio||1)*0.8)));
        var h=Math.max(1,Math.min(1000,Math.floor(canvas.clientHeight*(window.devicePixelRatio||1)*0.8)));
        if(canvas.width===w&&canvas.height===h) return;
        canvas.width=w;canvas.height=h;
        gl.bindTexture(gl.TEXTURE_2D,sceneTex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.bindTexture(gl.TEXTURE_2D,sceneDepth);gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,w,h,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
        gl.bindFramebuffer(gl.FRAMEBUFFER,sceneFbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,sceneTex,0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,sceneDepth,0);
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw new Error("Scene framebuffer unavailable");
      }
      var lightVP=multiply(perspective(Math.PI/2,1,0.1,20),lookAt([3.8,5.5,6.5],[0,0,0],[0,1,0]));
      var uMain={
        vp:gl.getUniformLocation(main,"uViewProjection"), light:gl.getUniformLocation(main,"uLightViewProjection"),
        time:gl.getUniformLocation(main,"uTime"), shadow:gl.getUniformLocation(main,"uShadow")
      };
      var uDepth={light:gl.getUniformLocation(depth,"uLightViewProjection")};
      var uPost={scene:gl.getUniformLocation(post,"uScene"),depth:gl.getUniformLocation(post,"uDepth"),texel:gl.getUniformLocation(post,"uTexel")};
      var started=performance.now(),frame=0,active=true,visible=true,raf=0,scroll=0;
      var observer=new IntersectionObserver(function(entries){visible=entries[0].isIntersecting;if(visible&&active&&!raf)raf=requestAnimationFrame(draw);},{threshold:0.02});
      observer.observe(media);
      function renderInstances(p, vp){
        gl.useProgram(p);
        if(p===main){gl.uniformMatrix4fv(uMain.vp,false,vp);gl.uniformMatrix4fv(uMain.light,false,lightVP);gl.uniform1f(uMain.time,(performance.now()-started)/1000);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,shadowTex);gl.uniform1i(uMain.shadow,0);}
        else gl.uniformMatrix4fv(uDepth.light,false,lightVP);
        gl.bindVertexArray(vao);gl.drawArraysInstanced(gl.TRIANGLES,0,36,instances.length);gl.bindVertexArray(null);
      }
      function draw(now){
        raf=0;if(!active||!visible||document.hidden)return;
        resizeTarget();
        var t=(now-started)/1000, aspect=canvas.width/canvas.height;
        var eye=[Math.sin(t*0.12+scroll)*0.48,1.25+scroll*0.22,7.2-Math.min(scroll,1)*0.38];
        var vp=multiply(perspective(0.76,aspect,0.1,30),lookAt(eye,[0,0,0],[0,1,0]));
        gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);
        gl.bindFramebuffer(gl.FRAMEBUFFER,shadowFbo);gl.viewport(0,0,shadowSize,shadowSize);gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.colorMask(false,false,false,false);renderInstances(depth,lightVP);gl.colorMask(true,true,true,true);
        gl.bindFramebuffer(gl.FRAMEBUFFER,sceneFbo);gl.viewport(0,0,canvas.width,canvas.height);
        gl.clearColor(0.008,0.018,0.032,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        renderInstances(main,vp);
        gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.disable(gl.DEPTH_TEST);gl.useProgram(post);
        gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,sceneTex);gl.uniform1i(uPost.scene,0);
        gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,sceneDepth);gl.uniform1i(uPost.depth,1);
        gl.uniform2f(uPost.texel,1/canvas.width,1/canvas.height);
        gl.viewport(0,0,canvas.width,canvas.height);gl.drawArrays(gl.TRIANGLES,0,3);
        raf=requestAnimationFrame(draw);
      }
      function onScroll(){var r=media.getBoundingClientRect();scroll=Math.max(0,Math.min(1,(window.innerHeight-r.top)/(window.innerHeight+r.height)));}
      function stop(){active=false;if(raf)cancelAnimationFrame(raf);raf=0;}
      function contextLost(e){e.preventDefault();stop();canvas.hidden=true;canvas.style.display="none";var video=media.querySelector("video");if(video)video.style.visibility="visible";}
      function contextRestored(){window.location.reload();}
      canvas.addEventListener("webglcontextlost",contextLost,false);
      canvas.addEventListener("webglcontextrestored",contextRestored,false);
      window.addEventListener("scroll",onScroll,{passive:true});
      document.addEventListener("visibilitychange",function(){if(!document.hidden&&active&&visible&&!raf)raf=requestAnimationFrame(draw);});
      window.addEventListener("resize",function(){if(active&&visible&&!raf)raf=requestAnimationFrame(draw);},{passive:true});
      onScroll();media.classList.add("iea-3d-ready");
      var video=media.querySelector("video");if(video){video.pause();video.style.visibility="hidden";}
      canvas.hidden=false;
      raf=requestAnimationFrame(draw);
      return true;
    } catch(err) {
      console.warn("Institutional EA 3D hero fell back to the existing video.",err);
      return false;
    }
  }

  function init() {
    var media=document.querySelector("#iea-public-landing .iea-hero-media");
    if(!media||media.dataset.iea3dReady==="true")return;
    media.dataset.iea3dReady="true";
    var canvas=document.createElement("canvas");
    canvas.className="iea-hero-3d-canvas";
    canvas.setAttribute("aria-hidden","true");
    canvas.hidden=true;
    media.insertBefore(canvas,media.firstChild);
    if(!createScene(canvas,media)){canvas.remove();var video=media.querySelector("video");if(video)video.play().catch(function(){});}
  }
  function start(){
    init();
    var mo=new MutationObserver(function(records){records.forEach(function(r){r.addedNodes.forEach(function(n){if(n.nodeType===1&&(n.id==="iea-public-landing"||n.querySelector&&n.querySelector("#iea-public-landing")))init();});});});
    mo.observe(document.documentElement,{childList:true,subtree:true});
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();