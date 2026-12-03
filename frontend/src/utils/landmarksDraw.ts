import type { FrameLandmarks } from '../types';

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const POSE_CONNECTIONS: Array<[number, number]> = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
];

export function drawLandmarksOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  landmarks: FrameLandmarks | null,
  mirrored: boolean,
): void {
  ctx.clearRect(0, 0, width, height);
  if (!landmarks) return;

  const mapX = (x: number) => (mirrored ? (1 - x) * width : x * width);
  const mapY = (y: number) => y * height;

  // 1. Pose upper-body skeleton
  if (landmarks.pose && landmarks.pose.length > 0) {
    const byIdx = new Map<number, { x: number; y: number }>();
    for (const p of landmarks.pose) {
      if (p.index !== undefined) {
        byIdx.set(p.index, { x: mapX(p.x), y: mapY(p.y) });
      }
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 2;
    for (const [a, b] of POSE_CONNECTIONS) {
      const pa = byIdx.get(a);
      const pb = byIdx.get(b);
      if (pa && pb) {
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }
    }

    ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
    for (const pt of byIdx.values()) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. Face key points
  if (landmarks.face && landmarks.face.length > 0) {
    ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
    for (const pt of landmarks.face) {
      ctx.beginPath();
      ctx.arc(mapX(pt.x), mapY(pt.y), 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 3. Hands (21 landmarks + connections)
  for (const hand of landmarks.hands || []) {
    const pts = hand.landmarks;
    if (!pts || pts.length < 21) continue;

    const isRight = hand.handedness.toLowerCase() === 'right';
    const strokeColor = isRight ? '#22d3ee' : '#34d399';
    const nodeColor = isRight ? '#cffafe' : '#d1fae5';

    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2.4;
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.beginPath();
      ctx.moveTo(mapX(pts[a].x), mapY(pts[a].y));
      ctx.lineTo(mapX(pts[b].x), mapY(pts[b].y));
      ctx.stroke();
    }

    for (let i = 0; i < pts.length; i++) {
      const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      ctx.fillStyle = isTip ? strokeColor : nodeColor;
      ctx.beginPath();
      ctx.arc(mapX(pts[i].x), mapY(pts[i].y), isTip ? 4.5 : 3.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
