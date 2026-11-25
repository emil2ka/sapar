/** Shadow map of the models around one place. */
import {
  DepthFormat,
  DepthTexture,
  LessEqualCompare,
  LinearFilter,
  OrthographicCamera,
  UnsignedIntType,
  Vector3,
  WebGLRenderTarget,
  type Matrix4,
  type Scene,
  type WebGLRenderer,
} from "three";
import type { Uniforms } from "./terrain-mesh";

export class ModelShadow {
  private readonly target: WebGLRenderTarget;
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 10);
  private readonly look = new Vector3();

  constructor(
    private readonly shared: Uniforms,
    size: number,
  ) {
    this.target = new WebGLRenderTarget(size, size, { depthBuffer: true, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
    const depth = new DepthTexture(size, size, UnsignedIntType);
    depth.format = DepthFormat;
    depth.compareFunction = LessEqualCompare;
    depth.minFilter = LinearFilter;
    depth.magFilter = LinearFilter;
    this.target.depthTexture = depth;
    // Until the first picture three binds its own empty shadow texture.
    shared.uShadowMap.value = null;
  }

  /** Draws the casters seen from the light around a sphere. */
  render(renderer: WebGLRenderer, casters: Scene, centre: Vector3, radius: number, toLight: Vector3) {
    const { camera } = this;
    camera.left = camera.bottom = -radius;
    camera.right = camera.top = radius;
    camera.near = 0.01;
    camera.far = radius * 5;
    camera.position.copy(centre).addScaledVector(toLight, radius * 2.5);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.look.copy(centre));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    (this.shared.uShadowMatrix.value as Matrix4).multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(casters, camera);
    renderer.setRenderTarget(previous);
    this.shared.uShadowMap.value = this.target.depthTexture;
    this.shared.uShadowOn.value = 1;
  }

  off() {
    this.shared.uShadowOn.value = 0;
  }

  dispose() {
    this.target.depthTexture?.dispose();
    this.target.dispose();
  }
}
