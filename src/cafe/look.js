import * as THREE from "three";
// adapted from the /drive look: render small into a target, then grain, ordered
// dither, grade and vignette on the way to the screen. night only, warm grade.
const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 uRes;
uniform float uTime;
uniform float uGrain;
uniform vec3 uGrade;
varying vec2 vUv;

float bayer(vec2 p) {
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  int i = x + y * 4;
  float m[16];
  m[0]=0.0; m[1]=8.0; m[2]=2.0; m[3]=10.0;
  m[4]=12.0; m[5]=4.0; m[6]=14.0; m[7]=6.0;
  m[8]=3.0; m[9]=11.0; m[10]=1.0; m[11]=9.0;
  m[12]=15.0; m[13]=7.0; m[14]=13.0; m[15]=5.0;
  for (int k = 0; k < 16; k++) if (k == i) return m[k] / 16.0;
  return 0.0;
}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 col = texture2D(tScene, vUv).rgb * uGrade;
  col = linearToOutputTexel(vec4(col, 1.0)).rgb;
  vec2 px = vUv * uRes;
  col += (hash(px + fract(uTime * 7.0) * 61.0) - 0.5) * uGrain;
  float v = smoothstep(1.25, 0.45, length((vUv - 0.5) * vec2(1.25, 1.0)));
  col *= mix(0.74, 1.0, v);
  col = floor(col * 31.0 + bayer(px)) / 31.0;
  gl_FragColor = vec4(col, 1.0);
}`;
export function createLook(renderer, scene) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    scene.background = new THREE.Color("#2a2c48");
    scene.fog = new THREE.Fog("#6a5f7e", 16, 55);
    // blue dusk spill through the windows, warm bounce off the plaster
    scene.add(new THREE.HemisphereLight("#7d84b0", "#6b5a48", 1.0));
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    const post = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
            tScene: { value: target.texture },
            uRes: { value: new THREE.Vector2(1, 1) },
            uTime: { value: 0 },
            uGrain: { value: 0.06 },
            uGrade: { value: new THREE.Vector3(1.02, 1.0, 0.96) },
        },
        depthTest: false,
        depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post);
    quad.frustumCulled = false;
    const postScene = new THREE.Scene();
    postScene.add(quad);
    const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    return {
        resize: (w, h) => {
            target.setSize(w, h);
            post.uniforms.uRes.value.set(w, h);
        },
        render: (camera, time) => {
            post.uniforms.uTime.value = time;
            renderer.setRenderTarget(target);
            renderer.render(scene, camera);
            renderer.setRenderTarget(null);
            renderer.render(postScene, postCam);
        },
        dispose: () => {
            target.dispose();
            post.dispose();
        },
    };
}
