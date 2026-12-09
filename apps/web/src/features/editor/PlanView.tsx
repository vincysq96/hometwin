import {
  addPolygonRoom,
  draftTargets,
  type DraftSnap,
  addWall,
  centroid,
  insertCorner,
  moveCorner,
  outlineProblem,
  removeCorner,
  stairGeometry,
  stairRise,
  polygonArea,
  isFrenchWindow,
  pointAlongWall,
  roomAt,
  restingHeight,
  snapDraftPoint,
  supportTop,
  snapPointToGrid,
  snapToNeighbour,
  snapToWall,
  updateFurniture,
  wallLength,
  wallNormal,
  wallPieces,
  type P2,
} from '@hometwin/editor-core';
import type {
  Floor,
  FurnitureItem,
  HomeScene,
  Opening,
  Skylight,
  Wall,
} from '@hometwin/scene-schema';
import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useEditor, useEditorStore } from './context';
import { clientToWorld, fitView, pan, zoomAt, type ViewBox } from './viewport';

type Drag =
  | { kind: 'furniture'; id: string; offset: P2; gesture: string }
  | { kind: 'pan'; last: { x: number; y: number } }
  | { kind: 'corner'; at: P2; gesture: string };

/** Corners of a skylight's plan rectangle (same convention as editor-core's skylightIssues). */
function skylightCorners(sky: Skylight): P2[] {
  const c = Math.cos(sky.rotation);
  const s = Math.sin(sky.rotation);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([u = 0, v = 0]) => ({
    x: sky.center.x + (u * sky.width * c) / 2 - (v * sky.length * s) / 2,
    z: sky.center.z + (u * sky.width * s) / 2 + (v * sky.length * c) / 2,
  }));
}

const pts = (outline: readonly P2[]) => outline.map((q) => `${q.x},${q.z}`).join(' ');

/** Plan symbol of a stair: its steps and landings, with an arrow pointing up the flight. */
function StairShape({
  scene,
  floor,
  stair,
  selected,
  onPointerDown,
}: {
  scene: HomeScene;
  floor: Floor;
  stair: NonNullable<Floor['stairs']>[number];
  selected: boolean;
  onPointerDown: (e: PointerEvent<SVGGElement>) => void;
}) {
  let rise = 0;
  try {
    rise = stairRise(scene, floor, stair);
  } catch {
    // target floor missing or not higher: draw nothing but the origin marker
  }
  const g = rise > 0 ? stairGeometry(stair, rise) : undefined;
  return (
    <g
      className={`plan-stair ${selected ? 'selected' : ''}`}
      data-testid={`stair-${stair.id}`}
      onPointerDown={onPointerDown}
    >
      {g && <polygon points={pts(g.footprint)} className="plan-stair-outline" />}
      {g &&
        [...g.landings, ...g.steps].map((b, i) => (
          <rect
            key={i}
            x={-b.size.x / 2}
            y={-b.size.z / 2}
            width={b.size.x}
            height={b.size.z}
            transform={`translate(${b.center.x} ${b.center.z}) rotate(${(b.rotationY * 180) / Math.PI})`}
          />
        ))}
      <circle cx={stair.origin.x} cy={stair.origin.z} r={0.08} className="plan-stair-start" />
    </g>
  );
}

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
    const pane = (
      <line
        x1={a.x}
        y1={a.z}
        x2={b.x}
        y2={b.z}
        className="plan-window"
        strokeWidth={wall.thickness * 0.4}
      />
    );
    if (!isFrenchWindow(opening)) return pane;
    // French window (M9): the glass line plus two leaves swinging into the room.
    const n = wallNormal(wall);
    const half = opening.width / 2;
    const mid = pointAlongWall(wall, opening.offset + half);
    const leaf = (hinge: P2, side: 1 | -1) => {
      const tip = { x: hinge.x + n.x * half, z: hinge.z + n.z * half };
      const sweep = side * (n.x * (b.z - a.z) - n.z * (b.x - a.x)) > 0 ? 0 : 1;
      return (
        <>
          <line x1={hinge.x} y1={hinge.z} x2={tip.x} y2={tip.z} />
          <path d={`M ${tip.x} ${tip.z} A ${half} ${half} 0 0 ${sweep} ${mid.x} ${mid.z}`} />
        </>
      );
    };
    return (
      <g className="plan-french-window" data-testid="french-window">
        {pane}
        <g className="plan-door">
          {leaf(a, 1)}
          {leaf(b, -1)}
        </g>
      </g>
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
  interactive,
  onSelect,
}: {
  wall: Wall;
  openings: Opening[];
  selected: boolean;
  /** False while a drawing tool is active: clicks go through to the plan. */
  interactive: boolean;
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
        if (!interactive) return;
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
  const [snap, setSnap] = useState<DraftSnap | null>(null);
  const cursor = snap?.point ?? null;
  // Room tool: the corners clicked so far.
  const [rawDraft, setDraft] = useState<P2[]>([]);
  const draft = tool === 'room' ? rawDraft : [];
  const [draftInvalid, setDraftInvalid] = useState(false);
  const floor = scene.geometry.floors.find((f) => f.id === floorId) ?? scene.geometry.floors[0];
  // Lower pieces first, so a lamp on a nightstand or a wall unit over a base unit is drawn on top.
  const furniture = scene.variant.furniture
    .filter((f) => f.floorId === floor.id)
    .sort((a, b) => a.position.y - b.position.y);

  const toWorld = (e: { clientX: number; clientY: number }): P2 => {
    const svg = svgRef.current;
    return svg ? clientToWorld({ x: e.clientX, y: e.clientY }, rectOf(svg), view) : { x: 0, z: 0 };
  };

  const grid = (p: P2): P2 => snapPointToGrid(p, store.getState().gridStep);
  // Room and wall tools: corners, right angles, walls, then the grid; Alt places freely (M10).
  const draftSnap = (p: P2, free: boolean): DraftSnap =>
    snapDraftPoint(p, {
      ...draftTargets(floor),
      draft: tool === 'wall' ? (wallStart ? [wallStart] : []) : draft,
      gridStep: store.getState().gridStep,
      free,
    });

  const closeDraft = (corners: P2[]) => {
    if (corners.length < 3 || outlineProblem(corners)) {
      setDraftInvalid(true);
      return;
    }
    let roomId: string | undefined;
    const ok = store.getState().dispatch(
      addPolygonRoom(
        {
          floorId: floor.id,
          name: t('editor.newRoomName', { n: floor.rooms.length + 1 }),
          type: 'other',
          outline: corners,
          height: 2.7,
        },
        (ids) => {
          roomId = ids.roomId;
        },
      ),
    );
    setDraft([]);
    setDraftInvalid(false);
    if (ok && roomId) store.getState().select({ kind: 'room', id: roomId });
  };

  useEffect(() => {
    if (tool !== 'room') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraft([]);
        setDraftInvalid(false);
      } else if (e.key === 'Enter' && draft.length > 0) {
        e.preventDefault();
        closeDraft(draft);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  });

  const onBackgroundDown = (e: PointerEvent<SVGSVGElement>) => {
    if (tool === 'wall') {
      const p = draftSnap(toWorld(e), e.altKey).point;
      if (!wallStart) setWallStart(p);
      else {
        if (Math.hypot(p.x - wallStart.x, p.z - wallStart.z) > 0.05) {
          store.getState().dispatch(addWall(floor.id, wallStart, p));
        }
        setWallStart(null);
      }
      return;
    }
    if (tool === 'room') {
      const p = draftSnap(toWorld(e), e.altKey).point;
      const first = draft[0];
      if (first && draft.length >= 3 && Math.hypot(p.x - first.x, p.z - first.z) < 0.2) {
        closeDraft(draft);
      } else if (!draft.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 0.01)) {
        setDraft([...draft, p]);
        setDraftInvalid(false);
      }
      return;
    }
    store.getState().select(null);
    (e.currentTarget as Partial<Element>).setPointerCapture?.(e.pointerId);
    setDrag({ kind: 'pan', last: { x: e.clientX, y: e.clientY } });
  };

  const onFurnitureDown = (item: FurnitureItem) => (e: PointerEvent<SVGGElement>) => {
    if (tool !== 'select') return; // drawing tools click through furniture
    e.stopPropagation();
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
    if (tool === 'wall' || tool === 'room') setSnap(draftSnap(p, e.altKey));
    if (!drag) return;
    if (drag.kind === 'corner') {
      const target = grid(p);
      if (Math.hypot(target.x - drag.at.x, target.z - drag.at.z) < 1e-4) return;
      // Invalid shapes (crossing sides) are refused: the corner stays where it was.
      if (store.getState().dispatch(moveCorner(floor.id, drag.at, target, drag.gesture))) {
        setDrag({ ...drag, at: target });
      }
      return;
    }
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
        // Kitchen runs: side by side with a neighbour on the same wall (M9).
        const side = snapToNeighbour(
          { ...item, rotationY, position: { ...item.position, x: target.x, z: target.z } },
          state.history.present.variant.furniture.filter((f) => f.floorId === item.floorId),
        );
        if (side) target = side;
      }
    }
    const roomId = roomAt(state.history.present, floor.id, target);
    // Pieces on furniture (M10): dropped over a nightstand or a TV unit, a piece rests on its top;
    // moved off it, back to the floor. Wall pieces (raised on purpose) keep their height.
    const onFloor = state.history.present.variant.furniture.filter(
      (f) => f.floorId === item.floorId,
    );
    const was = supportTop(item, onFloor);
    const base = was !== undefined && Math.abs(item.position.y - was) < 1e-3 ? 0 : item.position.y;
    const y = restingHeight(
      { ...item, rotationY, position: { ...item.position, x: target.x, z: target.z } },
      onFloor,
      base,
    );
    state.dispatch(
      updateFurniture(
        drag.id,
        {
          position: { x: target.x, y, z: target.z },
          rotationY,
          ...(roomId ? { roomId } : {}),
        },
        drag.gesture,
      ),
    );
  };

  const onUp = () => {
    if (drag?.kind === 'furniture' || drag?.kind === 'corner') store.getState().endGesture();
    setDrag(null);
  };

  const onWheel = (e: WheelEvent<SVGSVGElement>) => {
    setView((v) => zoomAt(v, toWorld(e), e.deltaY > 0 ? 1.1 : 1 / 1.1));
  };

  const selectedRoom =
    selection?.kind === 'room' ? floor.rooms.find((r) => r.id === selection.id) : undefined;
  const handle = Math.max(view.width, view.height) / 90; // handle radius, constant on screen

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
            </g>
          );
        })}
        {(floor.voids ?? []).map((v) => (
          <polygon key={v.id} points={pts(v.outline)} className="plan-void" />
        ))}
        {floor.rooms.flatMap((room) =>
          (room.beams ?? []).map((b) => (
            <line
              key={b.id}
              x1={b.start.x}
              y1={b.start.z}
              x2={b.end.x}
              y2={b.end.z}
              strokeWidth={b.width}
              className="plan-beam"
            />
          )),
        )}
        {floor.rooms.flatMap((room) =>
          (room.skylights ?? []).map((k) => (
            <polygon
              key={k.id}
              points={pts(skylightCorners(k))}
              className={`plan-skylight ${selection?.kind === 'skylight' && selection.id === k.id ? 'selected' : ''}`}
              data-testid={`skylight-${k.id}`}
              onPointerDown={(e) => {
                if (tool !== 'select') return;
                e.stopPropagation();
                store.getState().select({ kind: 'skylight', id: k.id });
              }}
            />
          )),
        )}
        {(floor.stairs ?? []).map((st) => (
          <StairShape
            key={st.id}
            scene={scene}
            floor={floor}
            stair={st}
            selected={selection?.kind === 'stair' && selection.id === st.id}
            onPointerDown={(e) => {
              if (tool !== 'select') return;
              e.stopPropagation();
              store.getState().select({ kind: 'stair', id: st.id });
            }}
          />
        ))}
        {floor.walls.map((wall) => (
          <WallShape
            key={wall.id}
            wall={wall}
            openings={floor.openings}
            selected={selection?.kind === 'wall' && selection.id === wall.id}
            interactive={tool === 'select'}
            onSelect={() => {
              store.getState().select({ kind: 'wall', id: wall.id });
            }}
          />
        ))}
        {/* Room names above beams, skylights and stairs (they do not catch clicks). */}
        {floor.rooms.map((room) => {
          const c = centroid(room.outline);
          return (
            <g key={`label-${room.id}`} className="plan-room-label">
              <text x={c.x} y={c.z - 0.15} textAnchor="middle" className="plan-room-name">
                {room.name}
              </text>
              <text x={c.x} y={c.z + 0.25} textAnchor="middle" className="plan-room-area">
                {polygonArea(room.outline).toFixed(1)} m²
              </text>
            </g>
          );
        })}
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
        {selectedRoom &&
          tool === 'select' &&
          selectedRoom.outline.map((q, i) => {
            const next = selectedRoom.outline[(i + 1) % selectedRoom.outline.length] ?? q;
            const mid = { x: (q.x + next.x) / 2, z: (q.z + next.z) / 2 };
            return (
              <g key={`h${i}`}>
                <g
                  className="plan-corner-add"
                  data-testid={`corner-add-${i}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    // Exactly on the side (not snapped): the shape must not change until dragged.
                    store.getState().dispatch(insertCorner(selectedRoom.id, i, mid));
                  }}
                >
                  <circle cx={mid.x} cy={mid.z} r={handle * 0.8} />
                  <text
                    x={mid.x}
                    y={mid.z}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={handle * 1.4}
                  >
                    +
                  </text>
                </g>
                <circle
                  cx={q.x}
                  cy={q.z}
                  r={handle}
                  className="plan-corner"
                  data-testid={`corner-${i}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    (svgRef.current as Partial<Element> | null)?.setPointerCapture?.(e.pointerId);
                    setDrag({ kind: 'corner', at: q, gesture: `corner-${++gestureCounter}` });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    store.getState().dispatch(removeCorner(selectedRoom.id, i));
                  }}
                />
              </g>
            );
          })}
        {tool === 'room' && draft.length > 0 && (
          <polyline
            points={pts(cursor ? [...draft, cursor] : draft)}
            className="plan-wall-preview"
            fill="none"
          />
        )}
        {tool === 'room' &&
          draft.map((q, i) => (
            <circle key={`d${i}`} cx={q.x} cy={q.z} r={handle * 0.7} className="plan-corner" />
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
        {(tool === 'wall' || tool === 'room') &&
          snap?.guides.map(([a, b], i) => (
            <line
              key={`g${i}`}
              x1={a.x}
              y1={a.z}
              x2={b.x}
              y2={b.z}
              className="plan-snap-guide"
              data-testid="snap-guide"
            />
          ))}
        {(tool === 'wall' || tool === 'room') &&
          snap &&
          (snap.kind === 'corner' || snap.kind === 'wall') && (
            <circle
              cx={snap.point.x}
              cy={snap.point.z}
              r={handle * 0.9}
              className="plan-snap-point"
              data-testid={`snap-${snap.kind}`}
            />
          )}
      </svg>
      <figcaption className="hint">
        {tool === 'wall'
          ? t('editor.wallToolHelp')
          : tool === 'room'
            ? t(draftInvalid ? 'editor.roomToolInvalid' : 'editor.roomToolHelp')
            : selectedRoom
              ? t('editor.cornersHelp')
              : t('editor.planHelp')}
      </figcaption>
    </figure>
  );
}
