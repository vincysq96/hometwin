/** Keeps several 3D views on the same viewpoint (side-by-side comparison, M4). */
export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
}

export interface CameraLink {
  publish(source: string, pose: CameraPose): void;
  subscribe(id: string, apply: (pose: CameraPose) => void): () => void;
  enabled: boolean;
}

export function createCameraLink(): CameraLink {
  const listeners = new Map<string, (pose: CameraPose) => void>();
  let applying = false; // a view moved by the link must not echo the move back
  return {
    enabled: true,
    publish(source, pose) {
      if (applying || !this.enabled) return;
      applying = true;
      try {
        for (const [id, apply] of listeners) if (id !== source) apply(pose);
      } finally {
        applying = false;
      }
    },
    subscribe(id, apply) {
      listeners.set(id, apply);
      return () => {
        listeners.delete(id);
      };
    },
  };
}
