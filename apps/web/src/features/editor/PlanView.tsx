import {
  addWall,
  centroid,
  polygonArea,
  pointAlongWall,
  roomAt,
  snapPointToGrid,
  snapToWall,
  updateFurniture,
  wallLength,
  wallNormal,
  wallPieces,
  type P2,
} from '@hometwin/editor-core';
import type { FurnitureItem, Opening, Wall } from '@hometwin/scene-schema';
import { useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useEditor, useEditorStore } from './context';
import { clientToWorld, fitView, pan, zoomAt, type ViewBox } from './viewport';

type Drag =
  | { kind: 'furniture'; id: string; offset: P2; gesture: string }
  | { kind: 'pan'; last: { x: number; y: number } };

let gestureCounter = 0;

function rectOf(el: SVGSVGElement) {
  const r = el.getBoundingClientRect();
  // jsdom and zero-size layouts: avoid division by zero.
  return { left: r.left, top: r.top, width: r.width || 1, height: r.height || 1 };
}

function OpeningMark({ wall, opening }: { wall: Wall; opening: Opening }) {
  const a = pointAlongWall(wall, opening.offset);
  const b = pointAlongWall(wall, opening.offset + opening.width);
  if (opening.kind === 'window') {
    return (
      <line
        x1={a.x}
        y1={a.z}
        x2={b.x}
        y2={b.z}
        className="plan-window"
        strokeWidth={wall.thickness * 0.4}
      />
    );
  }
  // Door: quarter arc from the hinge (near edge) into the room side of the wall normal.
  const n = wallNormal(wall);
  const tip = { x: a.x + n.x * opening.width, z: a.z + n.z * opening.width };
  return (
    <g className="plan-door">
      <line x1={a.x} y1={a.z} x2={tip.x} y2={tip.z} />
      <path
        d={`M ${tip.x} ${tip.z} A ${opening.width} ${opening.width} 0 0 ${n.x * (b.z - a.z) - n.z * (b.x - a.x) > 0 ? 0 : 1} ${b.x} ${b.z}`}
      />
    </g>
  );
}

function WallShape({
  wall,
  openings,
  selected,
  onSelect,
}: {
  wall: Wall;
  openings: Opening[];
  selected: boolean;
  onSelect: () => void;
}) {
  const pieces = wallPieces(wall, openings).filter((p) => p.bottom <= 1e-6);
  const mid = pointAlongWall(wall, wallLength(wall) / 2);
  const n = wallNormal(wall);
  const labelAt = {
    x: mid.x + n.x * (wall.thickness / 2 + 0.25),
    z: mid.z + n.z * (wall.thickness / 2 + 0.25),
  };
  return (
    <g
      className={`plan-wall ${selected ? 'selected' : ''}`}
      data-testid={`wall-${wall.id}`}
      onPointerDown={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {pieces.map((p, i) => {
        const a = pointAlongWall(wall, p.from);
        const b = pointAlongWall(wall, p.to);
        return <line key={i} x1={a.x} y1={a.z} x2={b.x} y2={b.z} strokeWidth={wall.thickness} />;
      })}
      {openings
        .filter((o) => o.wallId === wall.id)
        .map((o) => (
          <OpeningMark key={o.id} wall={wall} opening={o} />
        ))}
      <text
        x={labelAt.x}
        y={labelAt.z}
        className="plan-dim"
        textAnchor="middle"
        dominantBaseline="middle"
      >
        {wallLength(wall).toFixed(2)}
      </text>
    </g>
  );
}

function FurnitureShape({
  item,
  label,
  selected,
  colliding,
  onPointerDown,
}: {
  item: FurnitureItem;
  label: string;
  selected: boolean;
  colliding: boolean;
  onPointerDown: (e: PointerEvent<SVGGElement>) => void;
}) {
  const w = item.dimensions.x * item.scale.x;
  const d = item.dimensions.z * item.scale.z;
  const deg = (item.rotationY * 180) / Math.PI;
  return (
    <g
      transform={`translate(${item.position.x} ${item.position.z}) rotate(${-deg})`}
      className={`plan-furniture ${selected ? 'selected' : ''} ${colliding ? 'colliding' : ''}`}
      data-testid={`furniture-${item.id}`}
      onPointerDown={onPointerDown}
    >
      <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={0.03} />
      {/* front marker: local +Z is the front (ADR 0003) */}
      <line x1={-w / 4} y1={d / 2 - 0.05} x2={w / 4} y2={d / 2 - 0.05} className="plan-front" />
      <text
        className="plan-label"
        textAnchor="middle"
        dominantBaseline="middle"
        transform={`rotate(${deg})`}
      >
        {label}
      </text>
    </g>
  );
}

export function PlanView({ labelFor }: { labelFor: (item: FurnitureItem) => string }) {
  const { t } = useTranslation();
  const store = useEditorStore();
  const scene = useEditor((s) => s.history.present);
  const floorId = useEditor((s) => s.floorId);
  const selection = useEditor((s) => s.selection);
  const collisions = useEditor((s) => s.collisions);
  const tool = useEditor((s) => s.tool);
  const svgRef = useRef<SVGSVGElement>(null);
  // The view follows the content (auto-fit) until the user zooms or pans.
  const [userView, setUserView] = useState<ViewBox | null>(null);
  const fitted = useMemo(() => fitView(scene, floorId, 1.5), [scene, floorId]);
  const view = userView ?? fitted;
  const setView = (update: (v: ViewBox) => ViewBox) => {
    setUserView((v) => update(v ?? fitted));
  };
  const [drag, setDrag] = useState<Drag | null>(null);
  const [rawWallStart, setWallStart] = useState<P2 | null>(null);
  const wallStart = tool === 'wall' ? rawWallStart : null;
  const [cursor, setCursor] = useState<P2 | null>(null);
  const floor = scene.geometry.floors.find((f) => f.id === floorId) ?? scene.geometry.floors[0];
  const furniture = scene.variant.furniture.filter((f) => f.floorId === floor.id);

  const toWorld = (e: { clientX: number; clientY: number }): P2 => {
    const svg = svgRef.current;
    return svg ? clientToWorld({ x: e.clientX, y: e.clientY }, rectOf(svg), view) : { x: 0, z: 0 };
  };

  const grid = (p: P2): P2 => snapPointToGrid(p, store.getState().gridStep);

  const onBackgroundDown = (e: PointerEvent<SVGSVGElement>) => {
    if (tool === 'wall') {
      const p = grid(toWorld(e));
      if (!wallStart) setWallStart(p);
      else {
        if (Math.hypot(p.x - wallStart.x, p.z - wallStart.z) > 0.05) {
          store.getState().dispatch(addWall(floor.id, wallStart, p));
        }
        setWallStart(null);
      }
      return;
    }
    store.getState().select(null);
    (e.currentTarget as Partial<Element>).setPointerCapture?.(e.pointerId);
    setDrag({ kind: 'pan', last: { x: e.clientX, y: e.clientY } });
  };

  const onFurnitureDown = (item: FurnitureItem) => (e: PointerEvent<SVGGElement>) => {
    e.stopPropagation();
    if (tool !== 'select') return;
    store.getState().select({ kind: 'furniture', id: item.id });
    if (item.locked) return;
    const p = toWorld(e);
    (svgRef.current as Partial<Element> | null)?.setPointerCapture?.(e.pointerId);
    setDrag({
      kind: 'furniture',
      id: item.id,
      offset: { x: item.position.x - p.x, z: item.position.z - p.z },
      gesture: `drag-${item.id}-${++gestureCounter}`,
    });
  };

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const p = toWorld(e);
    if (tool === 'wall') setCursor(grid(p));
    if (!drag) return;
    if (drag.kind === 'pan') {
      const svg = svgRef.current;
      if (!svg) return;
      const r = rectOf(svg);
      const k = Math.max(view.width / r.width, view.height / r.height);
      setView((v) => pan(v, (e.clientX - drag.last.x) * k, (e.clientY - drag.last.y) * k));
      setDrag({ kind: 'pan', last: { x: e.clientX, y: e.clientY } });
      return;
    }
    const state = store.getState();
    const item = state.history.present.variant.furniture.find((f) => f.id === drag.id);
    if (!item) return;
    let target = grid({ x: p.x + drag.offset.x, z: p.z + drag.offset.z });
    let rotationY = item.rotationY;
    if (state.snapToWalls) {
      const snap = snapToWall(
        { ...item, position: { ...item.position, x: target.x, z: target.z } },
        floor.walls,
        0.25,
      );
      if (snap) {
        target = snap.position;
        rotationY = snap.rotationY;
      }
    }
    const roomId = roomAt(state.history.present, floor.id, target);
    state.dispatch(
      updateFurniture(
        drag.id,
        {
          position: { x: target.x, y: item.position.y, z: target.z },
          rotationY,
          ...(roomId ? { roomId } : {}),
        },
        drag.gesture,
      ),
    );
  };

  const onUp = () => {
    if (drag?.kind === 'furniture') store.getState().endGesture();
    setDrag(null);
  };

  const onWheel = (e: WheelEvent<SVGSVGElement>) => {
    setView((v) => zoomAt(v, toWorld(e), e.deltaY > 0 ? 1.1 : 1 / 1.1));
  };

  const gridLines = useMemo(() => {
    const lines: { x1: number; y1: number; x2: number; y2: number; major: boolean }[] = [];
    const step = view.width > 40 ? 5 : 1;
    for (let x = Math.floor(view.x / step) * step; x < view.x + view.width; x += step) {
      lines.push({ x1: x, y1: view.y, x2: x, y2: view.y + view.height, major: x % 5 === 0 });
    }
    for (let z = Math.floor(view.y / step) * step; z < view.y + view.height; z += step) {
      lines.push({ x1: view.x, y1: z, x2: view.x + view.width, y2: z, major: z % 5 === 0 });
    }
    return lines;
  }, [view]);

  return (
    <figure className="plan" aria-label={t('editor.plan')}>
      <svg
        ref={svgRef}
        role="img"
        aria-label={t('editor.plan')}
        viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
        preserveAspectRatio="xMidYMid meet"
        className={`plan-svg tool-${tool}`}
        onPointerDown={onBackgroundDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
      >
        <g className="plan-grid">
          {gridLines.map((l, i) => (
            <line
              key={i}
              x1={l.x1}
              y1={l.y1}
              x2={l.x2}
              y2={l.y2}
              className={l.major ? 'major' : undefined}
            />
          ))}
        </g>
        {floor.rooms.map((room) => {
          const c = centroid(room.outline);
          const selected = selection?.kind === 'room' && selection.id === room.id;
          return (
            <g
              key={room.id}
              className={`plan-room ${selected ? 'selected' : ''}`}
              data-testid={`room-${room.id}`}
              onPointerDown={(e) => {
                if (tool !== 'select') return;
                e.stopPropagation();
                store.getState().select({ kind: 'room', id: room.id });
              }}
            >
              <polygon points={room.outline.map((p) => `${p.x},${p.z}`).join(' ')} />
              <text x={c.x} y={c.z - 0.15} textAnchor="middle" className="plan-room-name">
                {room.name}
              </text>
              <text x={c.x} y={c.z + 0.25} textAnchor="middle" className="plan-room-area">
                {polygonArea(room.outline).toFixed(1)} m²
              </text>
            </g>
          );
        })}
        {floor.walls.map((wall) => (
          <WallShape
            key={wall.id}
            wall={wall}
            openings={floor.openings}
            selected={selection?.kind === 'wall' && selection.id === wall.id}
            onSelect={() => {
              if (tool === 'select') store.getState().select({ kind: 'wall', id: wall.id });
            }}
          />
        ))}
        {furniture.map((item) => (
          <FurnitureShape
            key={item.id}
            item={item}
            label={labelFor(item)}
            selected={selection?.kind === 'furniture' && selection.id === item.id}
            colliding={collisions.has(item.id)}
            onPointerDown={onFurnitureDown(item)}
          />
        ))}
        {tool === 'wall' && wallStart && cursor && (
          <line
            x1={wallStart.x}
            y1={wallStart.z}
            x2={cursor.x}
            y2={cursor.z}
            className="plan-wall-preview"
          />
        )}
      </svg>
      <figcaption className="hint">
        {tool === 'wall' ? t('editor.wallToolHelp') : t('editor.planHelp')}
      </figcaption>
    </figure>
  );
}
