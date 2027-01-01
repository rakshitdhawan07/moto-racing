import * as THREE from 'three';
export const SUN = new THREE.Vector3(-0.55, 0.56, -0.62).normalize();
export const HORIZON = new THREE.Color(0.60, 0.70, 0.80);

// The cloud shader is expensive, so it is rendered once into a cube map.
export function bakeSky(renderer, scene) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { sun: { value: SUN }, disk: { value: 1 }, hor: { value: HORIZON } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 sun; uniform float disk; uniform vec3 hor;
      float h(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<7;i++){ s+=a*n(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
      void main(){ vec3 v=normalize(d); float y=max(v.y,0.); float c=max(dot(v,sun),0.);
        vec3 sky=mix(hor, vec3(.13,.29,.62), pow(smoothstep(0.,.75,y),.62));
        sky += vec3(1.,.72,.42)*(pow(c,8.)*.10 + pow(c,64.)*.35);
        if(v.y>0.01){ vec2 p=v.xz/(v.y+.12)*1.25; float w=fbm(p*.7+3.);
          float q=fbm(p+w*1.1); float cov=smoothstep(.50,.76,q)*smoothstep(.01,.16,v.y);
          float lit=fbm(p+w*1.1+sun.xz*.22); vec3 cl=mix(vec3(1.25,1.2,1.14),vec3(.56,.62,.72),smoothstep(.42,.86,lit)); cl+=pow(c,10.)*.5;
          sky=mix(sky,cl,cov*.88); }
        if(v.y<0.) sky=mix(hor, vec3(.20,.23,.14), smoothstep(0.,-.12,v.y));
        sky += disk*vec3(1.,.93,.8)*(smoothstep(.99955,.99985,c)*30.);
        gl_FragColor=vec4(sky,1.); }`,
  });
  const s = new THREE.Scene(), box = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), mat); s.add(box);
  const shot = (size) => { const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false }); const cam = new THREE.CubeCamera(0.1, 50, rt); const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; cam.update(renderer, s); renderer.toneMapping = tm; return rt; };
  scene.background = shot(1024).texture;
  mat.uniforms.disk.value = 0; // no sun disk in reflections: avoids fireflies
  const env = shot(256), pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromCubemap(env.texture).texture; pm.dispose(); env.dispose(); box.geometry.dispose(); mat.dispose();
}
