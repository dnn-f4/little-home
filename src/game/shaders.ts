// High-quality, lightweight GLSL shaders:
// 1. Atmospheric Sky Dome (Rayleigh gradient, Mie sun/moon halo, soft FBM clouds, twinkling stars)
// 2. Pool Water PBR onBeforeCompile (multi-octave wave normals, dual-layer animated caustics, Fresnel sheen)
// 3. Architectural PBR onBeforeCompile (vertical warm/cool bounce + subtle Fresnel rim, safe cache key)
// 4. Optional Quarter-Res Volumetric Sun God-Rays Post-Pass (NaN-safe, IGN jitter, separable blur, zero resize thrashing)
import * as THREE from 'three';

export interface SkyController {
  mesh: THREE.Mesh;
  update: (params: {
    zenith: THREE.ColorRepresentation;
    horizon: THREE.ColorRepresentation;
    sunDir: THREE.Vector3;
    sunColor: THREE.ColorRepresentation;
    cloudOpacity: number;
    starStrength: number;
  }) => void;
  dispose: () => void;
}

export function createAtmosphericSkyDome(uTime: { value: number }): SkyController {
  const geo = new THREE.SphereGeometry(180, 28, 16);
  const uniforms = {
    uTime,
    uZenith: { value: new THREE.Color('#5f9be0') },
    uHorizon: { value: new THREE.Color('#d3e7fa') },
    uSunColor: { value: new THREE.Color('#fff4dd') },
    uSunDir: { value: new THREE.Vector3(0.25, 0.85, 0.2).normalize() },
    uCloudOpacity: { value: 0.42 },
    uStarStrength: { value: 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uCloudOpacity;
      uniform float uStarStrength;
      varying vec3 vDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p = rot * p * 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        // Smooth atmospheric gradient with subtle horizon lift
        float grad = pow(h, 0.58);
        vec3 sky = mix(uHorizon, uZenith, grad);

        // Below horizon blends softly to ground haze
        if (d.y < 0.0) {
          sky = mix(uHorizon, uHorizon * 0.55, clamp(-d.y * 4.0, 0.0, 1.0));
        }

        // Mie scattering halo + crisp sun/moon disc
        float mu = max(dot(d, normalize(uSunDir)), 0.0);
        float halo = pow(mu, 8.0) * 0.28 + pow(mu, 64.0) * 0.45;
        float disc = smoothstep(0.9985, 0.9994, mu) * 1.4;
        sky += uSunColor * (halo + disc);

        // Soft drifting clouds (only above horizon)
        if (d.y > 0.03 && uCloudOpacity > 0.01) {
          vec2 cuv = (d.xz / (d.y + 0.16)) * 1.4 + vec2(uTime * 0.012, uTime * 0.005);
          float cl = fbm(cuv);
          float cloudMask = smoothstep(0.46, 0.78, cl) * smoothstep(0.03, 0.22, d.y);
          vec3 cloudCol = mix(uHorizon * 1.05, vec3(1.0) * max(uSunColor, vec3(0.45)), 0.5 + 0.5 * pow(mu, 2.0));
          sky = mix(sky, cloudCol, cloudMask * uCloudOpacity);
        }

        // Crisp twinkling night stars
        if (uStarStrength > 0.01 && d.y > 0.04) {
          vec2 suv = floor(d.xz / (d.y + 0.25) * 140.0);
          float s = hash21(suv);
          if (s > 0.992) {
            float twinkle = 0.55 + 0.45 * sin(uTime * (2.0 + fract(s * 31.7) * 3.0) + s * 90.0);
            sky += vec3(0.88, 0.93, 1.0) * twinkle * uStarStrength * smoothstep(0.04, 0.35, d.y);
          }
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sky-dome';
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;

  return {
    mesh,
    update(p) {
      uniforms.uZenith.value.set(p.zenith);
      uniforms.uHorizon.value.set(p.horizon);
      uniforms.uSunColor.value.set(p.sunColor);
      uniforms.uSunDir.value.copy(p.sunDir).normalize();
      uniforms.uCloudOpacity.value = p.cloudOpacity;
      uniforms.uStarStrength.value = p.starStrength;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

// Upgraded pool water PBR shader (preserves lighting, reflections, and adds animated dual-layer caustics)
export function applyPoolWaterShader(
  m: THREE.MeshStandardMaterial,
  uTime: { value: number },
  uCausticStrength: { value: number },
): void {
  if (m.userData.waterShaderApplied) return;
  m.userData.waterShaderApplied = true;
  m.userData.air = true;
  m.roughness = 0.04;
  m.metalness = 0.18;
  m.transparent = true;
  m.opacity = 0.86;
  m.envMapIntensity = 1.25;

  m.onBeforeCompile = (shader) => {
    shader.uniforms.uT = uTime;
    shader.uniforms.uK = uCausticStrength;
    shader.vertexShader =
      'varying vec3 vWaterW;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vWaterW = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader =
      'uniform float uT, uK;\nvarying vec3 vWaterW;\n' +
      shader.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          vec2 wp = vWaterW.xz;
          float w1 = sin(wp.x * 5.2 + uT * 1.45) * cos(wp.y * 4.4 - uT * 1.15);
          float w2 = sin(wp.x * 11.7 - wp.y * 9.3 + uT * 2.1);
          float w3 = cos(wp.x * 18.0 + wp.y * 14.5 - uT * 2.55);
          vec2 gradW = vec2(w1 * 0.55 + w2 * 0.3 + w3 * 0.15, w2 * 0.55 - w1 * 0.3 + w3 * 0.15);
          normal = normalize(normal + vec3(gradW.x, gradW.y, 0.0) * 0.065);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          vec2 cp = vWaterW.xz * 2.4;
          float c1 = abs(sin(cp.x * 3.1 + sin(cp.y * 2.3 + uT * 0.9) + uT * 0.7) * sin(cp.y * 3.3 + sin(cp.x * 2.1 - uT * 0.8) - uT * 0.6));
          float c2 = abs(sin((cp.x + cp.y) * 2.6 - uT * 0.55) * cos((cp.x - cp.y) * 2.9 + uT * 0.65));
          float caustic = pow(1.0 - c1, 5.0) * 0.7 + pow(1.0 - c2, 6.0) * 0.45;
          float fres = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);
          totalEmissiveRadiance += vec3(0.45, 0.82, 0.96) * caustic * uK;
          totalEmissiveRadiance += vec3(0.18, 0.32, 0.42) * fres * (0.25 + uK * 0.4);`,
        );
  };
  m.customProgramCacheKey = () => 'rumah-water-v2';
  m.needsUpdate = true;
}

// Upgraded architectural PBR shader: warm/cool vertical bounce + soft Fresnel rim (skips water & mirrors)
export function applyArchitecturalShader(
  root: THREE.Object3D,
  uTime: { value: number },
): void {
  const done = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (done.has(m) || !(m instanceof THREE.MeshStandardMaterial)) continue;
      if (m.userData.waterShaderApplied || m.userData.air || /eau_piscine|mirror/i.test(m.name)) continue;
      if (m.userData.archShaderApplied) continue;
      done.add(m);
      m.userData.archShaderApplied = true;

      m.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = uTime;
        shader.vertexShader =
          'varying float vWorldH;\n' +
          shader.vertexShader.replace(
            '#include <project_vertex>',
            `#include <project_vertex>
            vWorldH = (modelMatrix * vec4(transformed, 1.0)).y;`,
          );
        shader.fragmentShader =
          'uniform float uTime;\nvarying float vWorldH;\n' +
          shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `float rim = pow(1.0 - max(0.0, abs(dot(normal, normalize(vViewPosition)))), 3.4);
            float hMix = smoothstep(0.0, 3.0, vWorldH);
            float floorBounce = 0.80 + 0.20 * smoothstep(0.0, 0.9, vWorldH);
            outgoingLight *= mix(vec3(0.90, 0.93, 1.02), vec3(1.04, 1.00, 0.95), hMix) * floorBounce;
            outgoingLight += vec3(1.0, 0.78, 0.52) * rim * (0.026 + 0.006 * sin(uTime * 0.75));
            #include <opaque_fragment>`,
          );
      };
      m.customProgramCacheKey = () => 'rumah-arch-v2';
      m.needsUpdate = true;
    }
  });
}

// Optimized Volumetric Sun God-Rays Post-Processor (safe on resize, zero leaks, auto-bypassed on software WebGL)
export interface PostPipeline {
  render: (tier: number) => void;
  resize: (width: number, height: number, dpr: number) => void;
  setActive: (enabled: boolean) => void;
  dispose: () => void;
}

const FULLSCREEN_VS = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export function createVolumetricPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  sun: THREE.DirectionalLight,
  isSoftwareGl: boolean,
): PostPipeline {
  let active = !isSoftwareGl;
  let curW = 1;
  let curH = 1;

  // Allocate render targets once; only call setSize() on resize (NEVER dispose on resize!)
  const depthTex = new THREE.DepthTexture(2, 2);
  const mainRT = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    depthTexture: depthTex,
  });

  const rayRT1 = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });
  const rayRT2 = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const blurMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VS,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    uniforms: {
      tInput: { value: null as THREE.Texture | null },
      uStep: { value: new THREE.Vector2() },
    },
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      uniform vec2 uStep;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tInput, vUv).rgb * 0.227027;
        c += (texture2D(tInput, vUv + uStep * 1.384615).rgb + texture2D(tInput, vUv - uStep * 1.384615).rgb) * 0.316216;
        c += (texture2D(tInput, vUv + uStep * 3.230769).rgb + texture2D(tInput, vUv - uStep * 3.230769).rgb) * 0.070270;
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });

  const rayMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VS,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    uniforms: {
      tDepth: { value: depthTex },
      uInvProj: { value: camera.projectionMatrixInverse },
      uCamWorld: { value: camera.matrixWorld },
      uCamPos: { value: new THREE.Vector3() },
      uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.2) },
      uColor: { value: new THREE.Color('#ffdca8') },
      uStrength: { value: 0.22 },
      uSteps: { value: 12 },
      uBoxMin: { value: new THREE.Vector3(-7.0, 0.0, -8.0) },
      uBoxMax: { value: new THREE.Vector3(6.5, 6.2, 3.8) },
    },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDepth;
      uniform mat4 uInvProj;
      uniform mat4 uCamWorld;
      uniform vec3 uCamPos;
      uniform vec3 uSunDir;
      uniform vec3 uColor;
      uniform float uStrength;
      uniform int uSteps;
      uniform vec3 uBoxMin;
      uniform vec3 uBoxMax;
      varying vec2 vUv;

      float ign(vec2 p) {
        return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
      }

      void main() {
        float d = texture2D(tDepth, vUv).x;
        vec4 clip = vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
        vec4 viewP = uInvProj * clip;
        vec3 worldP = (uCamWorld * vec4(viewP.xyz / max(viewP.w, 1e-5), 1.0)).xyz;
        vec3 ray = worldP - uCamPos;
        float dist = min(length(ray), 32.0);
        vec3 dir = ray / max(dist, 1e-4);

        // Guard against division by zero on axis-aligned view rays
        vec3 invDir = 1.0 / (sign(dir) * max(abs(dir), vec3(1e-4)));
        vec3 t0s = (uBoxMin - uCamPos) * invDir;
        vec3 t1s = (uBoxMax - uCamPos) * invDir;
        vec3 tmin = min(t0s, t1s);
        vec3 tmax = max(t0s, t1s);
        float tEnter = max(max(tmin.x, tmin.y), max(tmin.z, 0.0));
        float tExit = min(min(tmax.x, tmax.y), min(tmax.z, dist));
        float span = max(tExit - tEnter, 0.0);

        float mu = dot(dir, normalize(uSunDir));
        // Henyey-Greenstein forward scattering phase
        float g = 0.62;
        float phase = (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * mu, 0.05), 1.5);
        phase = min(phase, 3.2);

        // Subtle atmospheric haze glow toward window/sky directions (zero shadow-buffer format bugs!)
        float skyMask = smoothstep(0.92, 0.9999, d);
        float jitter = ign(gl_FragCoord.xy);
        float accum = 0.0;
        float stepLen = span / 12.0;
        for (int i = 0; i < 12; i++) {
          if (i >= uSteps) break;
          vec3 p = uCamPos + dir * (tEnter + stepLen * (float(i) + jitter));
          float hFall = smoothstep(0.2, 5.2, p.y);
          accum += hFall * stepLen;
        }
        float glow = (1.0 - exp(-accum * 0.085)) * phase * uStrength;
        glow += skyMask * max(mu, 0.0) * 0.14 * uStrength;
        gl_FragColor = vec4(uColor * glow, 1.0);
      }
    `,
  });

  const compositeMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VS,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    uniforms: {
      tScene: { value: mainRT.texture },
      tRays: { value: rayRT1.texture },
      uExposure: { value: 1.0 },
    },
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform sampler2D tRays;
      varying vec2 vUv;
      void main() {
        vec4 col = texture2D(tScene, vUv);
        vec3 rays = texture2D(tRays, vUv).rgb;
        gl_FragColor = vec4(col.rgb + rays * max(col.a, 0.25), col.a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const quad = new THREE.Mesh(quadGeo, compositeMat);
  const scratchDir = new THREE.Vector3();

  const drawPass = (material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quad, quadCam);
  };

  return {
    resize(width: number, height: number, dpr: number) {
      curW = Math.max(4, Math.floor(width * dpr));
      curH = Math.max(4, Math.floor(height * dpr));
      if (!active) return;
      mainRT.setSize(curW, curH);
      const rw = Math.max(2, curW >> 2);
      const rh = Math.max(2, curH >> 2);
      rayRT1.setSize(rw, rh);
      rayRT2.setSize(rw, rh);
    },
    setActive(enabled: boolean) {
      active = !isSoftwareGl && enabled;
      if (active) {
        mainRT.setSize(curW, curH);
        const rw = Math.max(2, curW >> 2);
        const rh = Math.max(2, curH >> 2);
        rayRT1.setSize(rw, rh);
        rayRT2.setSize(rw, rh);
      }
    },
    render(tier: number) {
      // Bypass multi-pass completely on software WebGL or Eco tier (tier 2)
      if (!active || tier >= 2) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }

      renderer.setRenderTarget(mainRT);
      renderer.render(scene, camera);

      const sunIntensity = sun.intensity;
      if (sunIntensity > 0.5) {
        rayMat.uniforms.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
        scratchDir.copy(sun.position).sub(sun.target.position).normalize();
        rayMat.uniforms.uSunDir.value.copy(scratchDir);
        rayMat.uniforms.uColor.value.copy(sun.color);
        rayMat.uniforms.uStrength.value = Math.min(0.28, sunIntensity * 0.085);
        rayMat.uniforms.uSteps.value = tier === 0 ? 12 : 7;

        drawPass(rayMat, rayRT1);

        // Separable quarter-res Gaussian blur
        blurMat.uniforms.tInput.value = rayRT1.texture;
        blurMat.uniforms.uStep.value.set(1.0 / rayRT1.width, 0);
        drawPass(blurMat, rayRT2);

        blurMat.uniforms.tInput.value = rayRT2.texture;
        blurMat.uniforms.uStep.value.set(0, 1.0 / rayRT2.height);
        drawPass(blurMat, rayRT1);
      }

      drawPass(compositeMat, null);
    },
    dispose() {
      mainRT.dispose();
      depthTex.dispose();
      rayRT1.dispose();
      rayRT2.dispose();
      quadGeo.dispose();
      blurMat.dispose();
      rayMat.dispose();
      compositeMat.dispose();
    },
  };
}
