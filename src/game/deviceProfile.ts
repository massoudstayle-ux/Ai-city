import * as THREE from 'three';

export interface DeviceRenderProfile {
  isSoftwareGl: boolean;
  isMobile: boolean;
  targetPixelRatio: number;
  antialias: boolean;
  shadowMapSize: number;
  shadowType: THREE.ShadowMapType;
  shadowBounds: number;
  maxAnisotropyCap: number;
  usePhysicalMaterials: boolean;
  loadGroundPbrMaps: boolean;
}

export function detectDeviceProfile(): DeviceRenderProfile {
  const isSoftwareGl = (() => {
    try {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return false;
    }
  })();

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const hasCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const isCapacitorNative =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'capacitor:' ||
      (window.location.hostname === 'localhost' &&
        !window.location.port &&
        /Android|iPhone|iPad|Mobile|wv/i.test(ua)));

  const isMobile =
    !isSoftwareGl &&
    (isCapacitorNative ||
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
      (hasCoarsePointer && Math.min(window.innerWidth, window.innerHeight) < 920));

  if (isSoftwareGl) {
    return {
      isSoftwareGl: true,
      isMobile: false,
      targetPixelRatio: 1,
      antialias: false,
      shadowMapSize: 1024,
      shadowType: THREE.PCFSoftShadowMap,
      shadowBounds: 52,
      maxAnisotropyCap: 4,
      usePhysicalMaterials: true,
      loadGroundPbrMaps: true,
    };
  }

  if (isMobile) {
    return {
      isSoftwareGl: false,
      isMobile: true,
      targetPixelRatio: Math.min(window.devicePixelRatio || 1, 1.15),
      antialias: false,
      shadowMapSize: 512,
      shadowType: THREE.BasicShadowMap,
      shadowBounds: 32,
      maxAnisotropyCap: 2,
      usePhysicalMaterials: false,
      loadGroundPbrMaps: false,
    };
  }

  return {
    isSoftwareGl: false,
    isMobile: false,
    targetPixelRatio: Math.min(window.devicePixelRatio || 1, 1.75),
    antialias: true,
    shadowMapSize: 1024,
    shadowType: THREE.PCFSoftShadowMap,
    shadowBounds: 55,
    maxAnisotropyCap: 8,
    usePhysicalMaterials: true,
    loadGroundPbrMaps: true,
  };
}
