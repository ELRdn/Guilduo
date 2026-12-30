import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Quest } from "../../types/questforge.ts";
import { getLocale } from "../../i18n.ts";
import { questRef } from "../relay-forge/model.ts";
import { Avatar, Btn, Dialog, Ghost, Icon, Line, Tool } from "./ui.tsx";
import { useFocus, assigneeName, status } from "./model.ts";
import { msg } from "./text.ts";
import { flowDate, layoutFlow, monday, offset } from "./quest-flow.ts";

export type FlowSettings = { day: boolean; zoom: number };
type Props = {
  rows: readonly Quest[];
  settings: FlowSettings;
  redraw: () => void;
  open: (id: string) => void;
  follow: (q: Quest) => void;
};

export function QuestFlow({ rows, settings, redraw, open, follow }: Props) {
  const { today, phone } = useFocus();
  const [focus, setFocus] = useState("");
  const [solo, list] = useState(false);
  const [wide, expand] = useState(false);
  const [width, measure] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const tap = useRef("");
  const marker = "flow" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const { day, zoom } = settings;
  useLayoutEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(() => measure(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [wide]);
  const tiny = zoom === 55;
  const labelWidth = phone ? 54 : 120;
  const columns = Math.max(2, Math.floor((width - labelWidth) / (phone ? 104 : tiny ? 185 : zoom >= 95 ? 295 : 230)));
  const {
    levels,
    positions,
    edges,
    solo: loose,
  } = useMemo(() => layoutFlow(rows, today, day, columns), [rows, today, day, columns]);
  const height = phone ? (tiny ? 72 : zoom >= 95 ? 132 : 103) : tiny ? 68 : zoom >= 95 ? 112 : 86;
  const gap = phone ? 42 : 48,
    pitch = height + gap;
  const span = Math.max(1, width - labelWidth);
  const cardWidth = Math.max(1, Math.min(span / columns - 12, phone ? 200 : zoom * 3.1));
  const neighbors = new Set([focus]);
  const links = edges.map(({ from, to }) => {
    const a = positions.get(from)!,
      b = positions.get(to)!;
    const x = a.col * span,
      y = a.row * pitch + gap / 2 + height,
      X = b.col * span,
      Y = b.row * pitch + gap / 2;
    const hot = focus === from || focus === to;
    if (hot) {
      neighbors.add(from);
      neighbors.add(to);
    }
    const bend = y + gap / 2;
    // Route long or backwards edges along an outside gutter, away from intervening cards.
    const via = x + X < span ? 2 : span - 2;
    const d =
      b.row === a.row + 1
        ? "M" + x + " " + y + " V" + bend + " H" + X + " V" + (Y - 2)
        : "M" + x + " " + y + " V" + (bend - 4) + " H" + via + " V" + (Y - gap / 2 + 4) + " H" + X + " V" + (Y - 2);
    return (
      <path
        key={from + ":" + to}
        d={d}
        className={hot ? "qfHot" : ""}
        markerEnd={"url(#" + marker + (hot ? "hot" : "edge") + ")"}
      />
    );
  });
  const fmt = new Intl.DateTimeFormat(getLocale(), { month: "numeric", day: "numeric", timeZone: "UTC" });
  const short = (s: string) => (s ? fmt.format(new Date(s + "T00:00:00Z")) : "");
  const current = day ? "1" : monday(today);
  const dateLabel = (key: string) =>
    day
      ? key === "0"
        ? msg("先に終える仕事")
        : key === "1"
          ? msg("今日")
          : msg("後続")
      : key === "undated"
        ? msg("予定日なし")
        : short(key) + " – " + short(offset(key, 6));
  function resize(step: number) {
    settings.zoom += step;
    redraw();
  }
  const frame = (
    <div className="qFlow" ref={box}>
      <div className="qFlowBar">
        <div className="qSwitch">
          {[msg("週"), msg("今日")].map((t, n) => (
            <button
              type="button"
              key={t}
              aria-pressed={day === !!n}
              onClick={() => {
                settings.day = !!n;
                setFocus("");
                redraw();
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <Ghost icon="Link2Off" disabled={!loose.length} onClick={() => list(true)}>
          {msg("未接続")} {loose.length}
        </Ghost>
        <div className="qZoom">
          <Tool icon="Minus" label={msg("縮小")} disabled={zoom === 55} onClick={() => resize(-20)} />
          <span>{zoom}%</span>
          <Tool icon="Plus" label={msg("拡大")} disabled={zoom === 115} onClick={() => resize(20)} />
          <Tool
            icon={wide ? "Minimize2" : "Maximize2"}
            label={wide ? msg("閉じる") : msg("全体を表示")}
            onClick={() => expand(!wide)}
          />
        </div>
      </div>
      {!levels.length && <p className="wHint">{msg("表示できるQuestがありません。")}</p>}
      <div
        className={"qMap" + (focus ? " tracing" : "")}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setFocus("");
        }}
      >
        <svg
          className="qLines"
          aria-hidden="true"
          style={{ left: labelWidth, width: span, height: levels.length * pitch }}
        >
          <defs>
            {["edge", "hot"].map((n) => (
              <marker
                key={n}
                id={marker + n}
                markerWidth="7"
                markerHeight="7"
                refX="6"
                refY="3.5"
                orient="auto"
                markerUnits="userSpaceOnUse"
              >
                <polygon points="0,0 7,3.5 0,7" fill={n === "hot" ? "var(--gold)" : "var(--muted)"} />
              </marker>
            ))}
          </defs>
          {links}
        </svg>
        {levels.map(({ key, start, items }, row) => (
          <div
            key={row}
            className={"qBand" + (key === current ? " now" : "") + (start ? " start" : "")}
            style={{ height: pitch }}
          >
            {start && (
              <div className="qPeriod" style={{ width: labelWidth }}>
                {!day && key === current && <b>{msg("今週")}</b>}
                {dateLabel(key)}
              </div>
            )}
            {items.map((q) => {
              const date = day && key === "1" ? today : flowDate(q),
                chosen = focus === q.id;
              return (
                <div
                  key={q.id}
                  className={"qNode" + (chosen ? " hot" : neighbors.has(q.id) ? " related" : "")}
                  style={{ left: labelWidth + positions.get(q.id)!.col * span, width: cardWidth, height }}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") setFocus(q.id);
                  }}
                  onFocus={() => setFocus(q.id)}
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget)) setFocus("");
                  }}
                >
                  <button
                    type="button"
                    className="qNodeBody"
                    aria-label={[q.title, status(q), short(date), assigneeName(q)].join(" · ")}
                    onClick={(e) => {
                      if (phone && e.detail && (tap.current !== q.id || focus !== q.id)) {
                        tap.current = q.id;
                        setFocus(q.id);
                        return;
                      }
                      open(q.id);
                    }}
                  >
                    <span className="qNodeMeta">
                      <Icon
                        name={
                          q.done || q.lifecycleState === "completed"
                            ? "CircleCheck"
                            : q.assignee.handoffState === "working"
                              ? "CircleDot"
                              : q.assignee.handoffState === "review_required"
                                ? "Clock3"
                                : "Circle"
                        }
                      />
                      {!tiny && (
                        <>
                          {!phone && <span>{questRef(q.id)}</span>}
                          <time>{date === today ? msg("今日") : short(date)}</time>
                          {!phone && (
                            <Avatar
                              id={q.assignee.type === "agent" ? q.assignee.id : undefined}
                              guest={q.assignee.type === "human" ? q.assignee.label : undefined}
                            />
                          )}
                        </>
                      )}
                    </span>
                    <strong>{q.title}</strong>
                    {zoom >= 95 && (
                      <small>
                        {assigneeName(q)} · {status(q)}
                      </small>
                    )}
                  </button>
                  <Tool
                    className="qFollow"
                    icon="Plus"
                    label={msg("後続を作成") + " · " + q.title}
                    onClick={() => {
                      expand(false);
                      follow(q);
                    }}
                  />
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {solo && (
        <Dialog title={msg("未接続")} close={() => list(false)}>
          {loose.map((q) => (
            <Line key={q.id} title={q.title} detail={short(flowDate(q))} onClick={() => open(q.id)} />
          ))}
        </Dialog>
      )}
    </div>
  );
  return wide ? (
    <Dialog title={msg("フロー")} close={() => expand(false)} extra="qFlowWide">
      {frame}
    </Dialog>
  ) : (
    frame
  );
}
