import {
  useRef,
  useEffect,
  useCallback,
  useId,
  useMemo,
  useState,
  memo,
  CSSProperties,
  KeyboardEvent,
} from 'react';
import {
  CurvePoint,
  Channel,
  GridStyle,
  CurveLineStyle,
  ControlPointStyle,
  HistogramStyle,
} from '../types';
import {
  sortPoints,
  clamp,
  monotoneCubicInterpolation,
  catmullRomInterpolation,
  CHANNEL_INFO,
} from '../utils/curve';
import { useCanvasInteraction } from '../hooks/useCanvasInteraction';
import { DEFAULT_STYLES, MIN_POINT_DISTANCE } from '../utils/constants';

interface CurveCanvasProps {
  width: number;
  height: number;
  points: CurvePoint[];
  channel: Channel;
  gridStyle?: GridStyle;
  curveStyle?: CurveLineStyle;
  controlPointStyle?: ControlPointStyle;
  histogramStyle?: HistogramStyle;
  histogramData?: ArrayLike<number>;
  wrapperStyle?: CSSProperties;
  disabled?: boolean;
  interpolation?: 'monotone' | 'catmullRom';
  onAddPoint: (channel: Channel, point: CurvePoint) => void;
  onRemovePoint: (channel: Channel, index: number) => void;
  onUpdatePoint: (channel: Channel, index: number, point: CurvePoint) => void;
}

/** Keyboard focus ring around a control point */
const FOCUS_RING_WIDTH = 2;
const FOCUS_RING_GAP = 2;

/** Keyboard step sizes, in curve units (0-255) */
const KEY_STEP = 1;
const KEY_STEP_LARGE = 10;

const VISUALLY_HIDDEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

export const CurveCanvas = memo(function CurveCanvas({
  width,
  height,
  points,
  channel,
  gridStyle = DEFAULT_STYLES.grid,
  curveStyle,
  controlPointStyle = DEFAULT_STYLES.controlPoint,
  histogramStyle = DEFAULT_STYLES.histogram,
  histogramData,
  wrapperStyle = DEFAULT_STYLES.canvasWrapper,
  disabled = false,
  interpolation = 'monotone',
  onAddPoint,
  onRemovePoint,
  onUpdatePoint,
}: CurveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointRefs = useRef<(HTMLDivElement | null)[]>([]);
  const pendingFocusRef = useRef<number | null>(null);
  const [focusedPointIndex, setFocusedPointIndex] = useState<number | null>(
    null
  );
  const hintId = useId();

  // Inset the plot area (the 0-255 square) so control points on its edges
  // are drawn, and hit-testable, in full instead of being clipped by the
  // canvas edge. The padding fits the largest drawn handle (hovered/active)
  // plus the keyboard focus ring. The canvas itself stays width x height.
  const pointStyle = { ...DEFAULT_STYLES.controlPoint, ...controlPointStyle };
  const maxHandleRadius =
    pointStyle.radius! * Math.max(pointStyle.hoverScale!, 1);
  const padding = Math.ceil(
    maxHandleRadius +
      Math.max(pointStyle.strokeWidth! / 2, FOCUS_RING_GAP + FOCUS_RING_WIDTH)
  );
  const plotWidth = Math.max(1, width - padding * 2);
  const plotHeight = Math.max(1, height - padding * 2);

  const sortedPoints = useMemo(() => sortPoints(points), [points]);
  const interpolateFn =
    interpolation === 'monotone'
      ? monotoneCubicInterpolation
      : catmullRomInterpolation;

  const {
    activePointIndex,
    hoveredPointIndex,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleMouseLeave,
    handleDoubleClick,
  } = useCanvasInteraction({
    points,
    channel,
    width: plotWidth,
    height: plotHeight,
    padding,
    disabled,
    onAddPoint,
    onRemovePoint,
    onUpdatePoint,
  });

  // A keyboard-focused point is highlighted like a dragged one
  const keyboardIndex =
    focusedPointIndex !== null && focusedPointIndex < sortedPoints.length
      ? focusedPointIndex
      : null;
  const highlightedIndex = activePointIndex ?? keyboardIndex;

  // Get device pixel ratio for sharp rendering
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  // Draw the canvas
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear canvas
    ctx.clearRect(0, 0, width * dpr, height * dpr);

    // Scale for device pixel ratio, then move to the plot area
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.translate(padding, padding);

    // Draw histogram if provided
    if (histogramStyle?.show && histogramData) {
      drawHistogram(ctx, histogramData, histogramStyle, plotWidth, plotHeight);
    }

    // Draw grid
    drawGrid(ctx, gridStyle, plotWidth, plotHeight);

    // Draw curve
    drawCurve(ctx, points, curveStyle, plotWidth, plotHeight, interpolateFn);

    // Draw control points
    drawControlPoints(
      ctx,
      points,
      controlPointStyle,
      plotWidth,
      plotHeight,
      highlightedIndex,
      hoveredPointIndex
    );

    ctx.restore();
  }, [
    width,
    height,
    padding,
    plotWidth,
    plotHeight,
    dpr,
    points,
    gridStyle,
    curveStyle,
    controlPointStyle,
    histogramStyle,
    histogramData,
    interpolateFn,
    highlightedIndex,
    hoveredPointIndex,
  ]);

  // Redraw on changes
  useEffect(() => {
    draw();
  }, [draw]);

  // Set canvas size
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    draw();
  }, [width, height, dpr, draw]);

  // Move focus to a point added from the keyboard once it exists
  useEffect(() => {
    const index = pendingFocusRef.current;
    pendingFocusRef.current = null;
    if (index !== null) pointRefs.current[index]?.focus();
  }, [points]);

  const handlePointKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>, index: number) => {
      if (disabled) return;
      const point = sortedPoints[index];
      if (!point) return;

      const last = sortedPoints.length - 1;
      const step = e.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
      const move = (dx: number, dy: number) =>
        onUpdatePoint(channel, index, { x: point.x + dx, y: point.y + dy });

      switch (e.key) {
        case 'ArrowUp':
          move(0, step);
          break;
        case 'ArrowDown':
          move(0, -step);
          break;
        case 'ArrowRight':
          move(step, 0);
          break;
        case 'ArrowLeft':
          move(-step, 0);
          break;
        case 'PageUp':
          move(0, KEY_STEP_LARGE);
          break;
        case 'PageDown':
          move(0, -KEY_STEP_LARGE);
          break;
        case 'Delete':
        case 'Backspace':
          // End points can't be removed (same rule as double-click).
          // Focus stays on this slot, which now holds the next point.
          if (index > 0 && index < last) onRemovePoint(channel, index);
          break;
        case 'Insert':
        case '+':
        case '=': {
          // Add a point on the curve, halfway to the next point (or to the
          // previous one from the last point), if there is room for it
          const from = index < last ? index : index - 1;
          const a = sortedPoints[from];
          const b = sortedPoints[from + 1];
          if (!a || !b || b.x - a.x < MIN_POINT_DISTANCE * 2) break;
          const x = Math.round((a.x + b.x) / 2);
          const y = clamp(Math.round(interpolateFn(sortedPoints, x)), 0, 255);
          pendingFocusRef.current = from + 1;
          onAddPoint(channel, { x, y });
          break;
        }
        default:
          return;
      }
      e.preventDefault();
    },
    [
      disabled,
      sortedPoints,
      channel,
      interpolateFn,
      onUpdatePoint,
      onRemovePoint,
      onAddPoint,
    ]
  );

  const channelLabel = CHANNEL_INFO[channel].label;
  const ringSize = (maxHandleRadius + FOCUS_RING_GAP) * 2;

  return (
    <div style={wrapperStyle}>
      <div
        role="group"
        aria-label={`${channelLabel} curve editor`}
        style={{ position: 'relative', width, height }}
      >
        <canvas
          ref={canvasRef}
          style={{
            display: 'block',
            // Let pointer events drive dragging on touch screens instead of scrolling
            touchAction: disabled ? 'auto' : 'none',
            cursor: disabled
              ? 'not-allowed'
              : hoveredPointIndex !== null
              ? 'grab'
              : 'crosshair',
          }}
          onPointerDown={handleMouseDown}
          onPointerMove={handleMouseMove}
          onPointerUp={handleMouseUp}
          onPointerLeave={handleMouseLeave}
          onDoubleClick={handleDoubleClick}
        />
        {/*
          One focusable slider per control point, laid over the canvas so
          keyboard and screen reader users can reach and edit the points.
          They ignore the pointer, so mouse/touch/pen still go to the canvas.
        */}
        {sortedPoints.map((point, index) => (
          <div
            key={index}
            ref={(el) => {
              pointRefs.current[index] = el;
            }}
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-label={`${channelLabel} curve point ${index + 1} of ${
              sortedPoints.length
            }`}
            aria-describedby={hintId}
            aria-disabled={disabled || undefined}
            aria-valuemin={0}
            aria-valuemax={255}
            aria-valuenow={point.y}
            aria-valuetext={`Input ${point.x}, output ${point.y}`}
            onKeyDown={(e) => handlePointKeyDown(e, index)}
            onFocus={() => setFocusedPointIndex(index)}
            onBlur={() => setFocusedPointIndex(null)}
            style={{
              position: 'absolute',
              left: padding + (point.x / 255) * plotWidth - ringSize / 2,
              top: padding + (1 - point.y / 255) * plotHeight - ringSize / 2,
              width: ringSize,
              height: ringSize,
              borderRadius: '50%',
              boxSizing: 'border-box',
              pointerEvents: 'none',
              outline: 'none',
              boxShadow:
                index === keyboardIndex
                  ? `0 0 0 ${FOCUS_RING_WIDTH}px ${pointStyle.activeFill}`
                  : 'none',
            }}
          />
        ))}
        <span id={hintId} style={VISUALLY_HIDDEN}>
          Arrow keys move the point, hold Shift for bigger steps. Up and down
          change the output, left and right the input. Delete removes the
          point, Insert or plus adds one after it. The end points can only
          move up and down and cannot be removed.
        </span>
      </div>
    </div>
  );
});

// Helper function to draw the grid
function drawGrid(
  ctx: CanvasRenderingContext2D,
  style: GridStyle,
  width: number,
  height: number
) {
  const { color, lineWidth, subdivisions, showDiagonal, diagonalColor } = {
    ...DEFAULT_STYLES.grid,
    ...style,
  };

  ctx.strokeStyle = color!;
  ctx.lineWidth = lineWidth!;

  // Draw vertical and horizontal lines
  const step = width / subdivisions!;
  for (let i = 1; i < subdivisions!; i++) {
    const pos = i * step;

    // Vertical line
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, height);
    ctx.stroke();

    // Horizontal line
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(width, pos);
    ctx.stroke();
  }

  // Draw border
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

  // Draw diagonal (baseline)
  if (showDiagonal) {
    ctx.strokeStyle = diagonalColor!;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, height);
    ctx.lineTo(width, 0);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

// Helper function to draw the histogram
function drawHistogram(
  ctx: CanvasRenderingContext2D,
  data: ArrayLike<number>,
  style: HistogramStyle,
  width: number,
  height: number
) {
  const { opacity, fillColor } = { ...DEFAULT_STYLES.histogram, ...style };

  // Find max value for normalization
  let max = 0;
  for (let i = 0; i < data.length; i++) {
    if (data[i] > max) max = data[i];
  }

  if (max === 0) return;

  ctx.fillStyle = fillColor!;
  ctx.globalAlpha = opacity!;

  const barWidth = width / 256;

  for (let i = 0; i < 256; i++) {
    const barHeight = (data[i] / max) * height;
    const x = i * barWidth;
    ctx.fillRect(x, height - barHeight, barWidth, barHeight);
  }

  ctx.globalAlpha = 1;
}

// Helper function to draw the curve
function drawCurve(
  ctx: CanvasRenderingContext2D,
  points: CurvePoint[],
  style: CurveLineStyle | undefined,
  width: number,
  height: number,
  interpolate: (points: CurvePoint[], x: number) => number
) {
  const sorted = sortPoints(points);
  if (sorted.length === 0) return;

  const { color, width: lineWidth, shadowColor, shadowBlur } = {
    ...DEFAULT_STYLES.curve.master,
    ...style,
  };

  // Set up shadow
  if (shadowColor && shadowBlur) {
    ctx.shadowColor = shadowColor;
    ctx.shadowBlur = shadowBlur;
  }

  ctx.strokeStyle = color!;
  ctx.lineWidth = lineWidth!;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();

  // Draw curve by interpolating each x position
  for (let px = 0; px <= width; px++) {
    const curveX = (px / width) * 255;
    const curveY = interpolate(sorted, curveX);
    const canvasY = height - (curveY / 255) * height;

    if (px === 0) {
      ctx.moveTo(px, canvasY);
    } else {
      ctx.lineTo(px, canvasY);
    }
  }

  ctx.stroke();

  // Reset shadow
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
}

// Helper function to draw control points
function drawControlPoints(
  ctx: CanvasRenderingContext2D,
  points: CurvePoint[],
  style: ControlPointStyle,
  width: number,
  height: number,
  activeIndex: number | null,
  hoveredIndex: number | null
) {
  const sorted = sortPoints(points);
  const {
    radius,
    fill,
    stroke,
    strokeWidth,
    activeFill,
    activeStroke,
    hoverScale,
  } = {
    ...DEFAULT_STYLES.controlPoint,
    ...style,
  };

  sorted.forEach((point, index) => {
    const canvasX = (point.x / 255) * width;
    const canvasY = height - (point.y / 255) * height;

    const isActive = index === activeIndex;
    const isHovered = index === hoveredIndex;
    const scale = isHovered || isActive ? hoverScale! : 1;
    const currentRadius = radius! * scale;

    ctx.beginPath();
    ctx.arc(canvasX, canvasY, currentRadius, 0, Math.PI * 2);

    // Fill
    ctx.fillStyle = isActive ? activeFill! : fill!;
    ctx.fill();

    // Stroke
    ctx.strokeStyle = isActive ? activeStroke! : stroke!;
    ctx.lineWidth = strokeWidth!;
    ctx.stroke();
  });
}
