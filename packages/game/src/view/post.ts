// The picture's last passes, as the release played today draws them (the GOG release's wrapper, its shaders in the
// installer's data/Shaders: SceneBrightness, BloomBrightness, BlurHorizontal / BlurVertical, Composition, Gamma.fxh;
// docs/engine-re.md "Why the reference looks brighter"). The scene is drawn into a picture of its own; then
//   1. the scene's brightness s: the mean of its luminance (0.2126, 0.7152, 0.0722);
//   2. what glows: colour × clamp((luminance − threshold) / 0.3 × 1.5, 0, 1), the threshold 0.70 in a dark scene
//      (s ≤ 0.1) rising to 1.0 (nothing glows) by s = 0.2;
//   3. that blurred across and down (nine taps each, the wrapper's weights);
//   4. scene + glow × intensity; in a dark scene blue × 0.8 and green × 0.97 (back to 1 by s = 0.2);
//   5. the options' gamma and brightness: pow(rgb, 1 / gamma) + brightness, the sliders' default 50 taken as gamma
//      1.0 and brightness 0 (their mapping is inside the wrapper's library and was not read; 1.3 was guessed first,
//      but two Let's Play videos measure as the plain picture: docs/engine-re.md "Lighting against the Let's Play" 6).
// So a torch in a dark cave has a soft halo and a warm cast, and daylight is left as it is. Not known and chosen
// here: the glow picture's size (a quarter of the screen each way) and the glow's intensity (1).
import * as THREE from "three";

export const GAMMA = 1;
const GLOW = { size: 0.25, intensity: 1 };

const VERT = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const LUM = "const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);";
/** The scene's brightness from the small picture's last mip, as the wrapper's 0..1 between dark and light. */
const SCENE = "float sceneLight(sampler2D lum){ return (clamp(textureLod(lum, vec2(0.5), 10.0).r, 0.1, 0.2) - 0.1) * 10.0; }";

export class Post {
  private scene: THREE.WebGLRenderTarget;
  private lum: THREE.WebGLRenderTarget;
  private glowA: THREE.WebGLRenderTarget;
  private glowB: THREE.WebGLRenderTarget;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private stage = new THREE.Scene();
  private toLum: THREE.ShaderMaterial;
  private bright: THREE.ShaderMaterial;
  private blur: THREE.ShaderMaterial;
  private compose: THREE.ShaderMaterial;

  constructor() {
    const small = { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    // The scene's own picture holds the colours as the screen would (the materials encode them themselves: level3d.ts).
    this.scene = new THREE.WebGLRenderTarget(4, 4, { samples: 4, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.lum = new THREE.WebGLRenderTarget(64, 64, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.glowA = new THREE.WebGLRenderTarget(4, 4, small);
    this.glowB = new THREE.WebGLRenderTarget(4, 4, small);
    const mat = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false });
    this.toLum = mat({ map: { value: this.scene.texture } }, `uniform sampler2D map; varying vec2 vUv; ${LUM} void main(){ gl_FragColor = vec4(vec3(dot(LUM, texture2D(map, vUv).rgb)), 1.0); }`);
    this.bright = mat(
      { map: { value: this.scene.texture }, lum: { value: this.lum.texture } },
      `uniform sampler2D map; uniform sampler2D lum; varying vec2 vUv; ${LUM} ${SCENE}
void main(){ vec3 c = texture2D(map, vUv).rgb; float over = clamp(dot(LUM, c) - mix(0.70, 1.0, sceneLight(lum)), 0.0, 1.0) / 0.3;
  gl_FragColor = vec4(c * clamp(over * 1.5, 0.0, 1.0), 1.0); }`,
    );
    this.blur = mat(
      { map: { value: null }, off: { value: new THREE.Vector2() } },
      `uniform sampler2D map; uniform vec2 off; varying vec2 vUv;
void main(){ float w[5]; w[0] = 0.227027; w[1] = 0.1945946; w[2] = 0.1216216; w[3] = 0.054054; w[4] = 0.016216;
  vec3 c = texture2D(map, vUv).rgb * w[0];
  for (int i = 1; i < 5; i++) { c += texture2D(map, vUv + off * float(i)).rgb * w[i]; c += texture2D(map, vUv - off * float(i)).rgb * w[i]; }
  gl_FragColor = vec4(c, 1.0); }`,
    );
    this.compose = mat(
      { map: { value: this.scene.texture }, glow: { value: this.glowA.texture }, lum: { value: this.lum.texture } },
      `uniform sampler2D map; uniform sampler2D glow; uniform sampler2D lum; varying vec2 vUv; ${SCENE}
void main(){ float light = sceneLight(lum); vec3 c = texture2D(map, vUv).rgb + texture2D(glow, vUv).rgb * ${GLOW.intensity.toFixed(2)};
  c.b *= mix(0.8, 1.0, light); c.g *= mix(0.97, 1.0, light);
  gl_FragColor = vec4(clamp(pow(max(c, vec3(0.0)), vec3(${(1 / GAMMA).toFixed(4)})), 0.0, 1.0), 1.0); }`,
    );
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  /** The scene is drawn into its own picture from here on (until `end`). */
  begin(renderer: THREE.WebGLRenderer) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (this.scene.width !== size.x || this.scene.height !== size.y) {
      this.scene.setSize(size.x, size.y);
      const w = Math.max(1, Math.round(size.x * GLOW.size));
      const h = Math.max(1, Math.round(size.y * GLOW.size));
      this.glowA.setSize(w, h);
      this.glowB.setSize(w, h);
    }
    renderer.setRenderTarget(this.scene);
  }

  private pass(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(this.stage, this.cam);
  }

  /** The passes, the last onto the screen. */
  end(renderer: THREE.WebGLRenderer) {
    this.pass(renderer, this.toLum, this.lum);
    this.pass(renderer, this.bright, this.glowA);
    this.blur.uniforms.map.value = this.glowA.texture;
    (this.blur.uniforms.off.value as THREE.Vector2).set(1 / this.glowA.width, 0);
    this.pass(renderer, this.blur, this.glowB);
    this.blur.uniforms.map.value = this.glowB.texture;
    (this.blur.uniforms.off.value as THREE.Vector2).set(0, 1 / this.glowA.height);
    this.pass(renderer, this.blur, this.glowA);
    this.pass(renderer, this.compose, null);
  }

  dispose() {
    for (const t of [this.scene, this.lum, this.glowA, this.glowB]) t.dispose();
    for (const m of [this.toLum, this.bright, this.blur, this.compose]) m.dispose();
    this.quad.geometry.dispose();
  }
}
